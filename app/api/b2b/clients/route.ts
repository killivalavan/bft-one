import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { readPrivateStoreKey } from "@/lib/auth/serverCostSheet";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const auth = await authenticateRequest(req);
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user: caller, supa } = auth;
    const { searchParams } = new URL(req.url);
    const requestedBizId = searchParams.get("business_id");

    if (requestedBizId && requestedBizId !== "default" && requestedBizId !== caller.businessId) {
      return NextResponse.json(
        { error: "Forbidden: Cannot access clients belonging to another business." },
        { status: 403 }
      );
    }

    const businessId = caller.businessId;

    // 1. Try dedicated b2b_clients table
    const { data: tableData, error: tableError } = await supa
      .from("b2b_clients")
      .select("id, name, phone, address, linked_business_id, channel, created_at")
      .eq("business_id", businessId)
      .order("name", { ascending: true });

    if (!tableError && tableData && tableData.length > 0) {
      const mapped = tableData
        .filter((c: any) => !c.channel || c.channel === "b2b")
        .map((c: any) => ({
          id: c.id,
          name: c.name,
          phone: c.phone || "",
          address: c.address || "",
          business_id: c.linked_business_id || undefined,
        }));
      if (mapped.length > 0) {
        return NextResponse.json({ ok: true, clients: mapped, source: "table" });
      }
    }

    // 2. Fallback: read from business_private_store / businesses.enabled_modules._b2b_clients
    const { data: biz, error: bizError } = await supa
      .from("businesses")
      .select("enabled_modules")
      .eq("id", businessId)
      .maybeSingle();

    if (bizError) {
      return NextResponse.json({ error: bizError.message }, { status: 500 });
    }

    const privateClients = await readPrivateStoreKey<any[]>(
      supa,
      businessId,
      "_b2b_clients",
      biz?.enabled_modules?._b2b_clients
    );
    const rawClients = Array.isArray(privateClients) ? privateClients : [];
    const clients = [...rawClients].sort((a: any, b: any) =>
      (a.name || "").localeCompare(b.name || "")
    );

    return NextResponse.json({ ok: true, clients, source: "modules_fallback" });
  } catch (err: any) {
    console.error("GET /api/b2b/clients error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await authenticateRequest(req);
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user: caller, supa } = auth;
    const body = await req.json().catch(() => ({}));
    const { action } = body;

    if (body.business_id && body.business_id !== "default" && body.business_id !== caller.businessId) {
      return NextResponse.json(
        { error: "Forbidden: Cannot modify clients for another business." },
        { status: 403 }
      );
    }

    const business_id = caller.businessId;

    // Handle bulk sync (Admin only)
    if (action === "sync" && Array.isArray(body.clients)) {
      if (!caller.isAdmin && !caller.isSuperAdmin) {
        return NextResponse.json(
          { error: "Forbidden: Only store administrators can bulk-sync clients." },
          { status: 403 }
        );
      }
      const incomingList = body.clients.filter((c: any) => c && c.name && c.name.trim());

      // Try table upsert
      const { error: upsertError } = await supa.from("b2b_clients").upsert(
        incomingList.map((c: any) => ({
          id: c.id || `store-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          business_id,
          name: c.name.trim(),
          phone: c.phone || "",
          address: c.address || "",
          linked_business_id: c.business_id || null,
          updated_at: new Date().toISOString(),
        })),
        { onConflict: "id" }
      );

      if (!upsertError) {
        return NextResponse.json({ ok: true, count: incomingList.length, source: "table" });
      }

      // Fallback: merge into business_private_store._b2b_clients (and enabled_modules if unavailable)
      const { data: biz } = await supa
        .from("businesses")
        .select("enabled_modules")
        .eq("id", business_id)
        .maybeSingle();

      const existingRaw = await readPrivateStoreKey<any[]>(
        supa,
        business_id,
        "_b2b_clients",
        biz?.enabled_modules?._b2b_clients
      );
      const existing: any[] = Array.isArray(existingRaw) ? existingRaw : [];

      const map = new Map<string, any>();
      // Preserve existing
      existing.forEach((item) => {
        if (item?.name) map.set(item.name.toLowerCase().trim(), item);
      });
      // Incoming items override/add
      incomingList.forEach((item: any) => {
        if (item?.name) {
          const key = item.name.toLowerCase().trim();
          map.set(key, {
            id: item.id || `store-${Date.now()}`,
            name: item.name.trim(),
            phone: item.phone || "",
            address: item.address || "",
            business_id: item.business_id || undefined,
          });
        }
      });

      const merged = Array.from(map.values());
      const { error: privateErr } = await supa.from("business_private_store").upsert(
        {
          business_id,
          key: "_b2b_clients",
          data: merged,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "business_id,key" }
      );

      if (privateErr) {
        const nextModules = {
          ...(biz?.enabled_modules || {}),
          _b2b_clients: merged,
        };

        await supa
          .from("businesses")
          .update({ enabled_modules: nextModules })
          .eq("id", business_id);
      }

      return NextResponse.json({ ok: true, clients: merged, source: "modules_fallback" });
    }

    // Single client add (staff may add walk-in clients, but cannot assign linked_business_id or overwrite an ID)
    const { name, phone, address, linked_business_id, id } = body;
    if (!name || !name.trim()) {
      return NextResponse.json({ error: "Store/Client name is required" }, { status: 400 });
    }

    const isAdmin = Boolean(caller.isAdmin || caller.isSuperAdmin);
    const clientId = isAdmin && id ? id : `store-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const safeLinkedBizId = isAdmin ? (linked_business_id || null) : null;
    const newClient = {
      id: clientId,
      name: name.trim(),
      phone: phone?.trim() || "",
      address: address?.trim() || "",
      business_id: safeLinkedBizId || undefined,
    };

    // 1. Try table upsert
    const { error: insertError } = await supa
      .from("b2b_clients")
      .upsert(
        {
          id: clientId,
          business_id,
          name: newClient.name,
          phone: newClient.phone,
          address: newClient.address,
          linked_business_id: safeLinkedBizId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      )
      .select()
      .maybeSingle();

    if (!insertError) {
      return NextResponse.json({ ok: true, client: newClient, source: "table" });
    }

    // 2. Fallback: save to business_private_store._b2b_clients (and enabled_modules if private store unavailable)
    const { data: biz } = await supa
      .from("businesses")
      .select("enabled_modules")
      .eq("id", business_id)
      .maybeSingle();

    const existingRaw = await readPrivateStoreKey<any[]>(
      supa,
      business_id,
      "_b2b_clients",
      biz?.enabled_modules?._b2b_clients
    );
    const existing: any[] = Array.isArray(existingRaw) ? existingRaw : [];

    const updated = [
      newClient,
      ...existing.filter((c) => c.name.toLowerCase().trim() !== newClient.name.toLowerCase().trim()),
    ];

    const { error: privateErr } = await supa.from("business_private_store").upsert(
      {
        business_id,
        key: "_b2b_clients",
        data: updated,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "business_id,key" }
    );

    if (privateErr) {
      const nextModules = {
        ...(biz?.enabled_modules || {}),
        _b2b_clients: updated,
      };
      const { error: updateError } = await supa
        .from("businesses")
        .update({ enabled_modules: nextModules })
        .eq("id", business_id);

      if (updateError) {
        return NextResponse.json({ error: updateError.message }, { status: 500 });
      }
    }

    return NextResponse.json({ ok: true, client: newClient, clients: updated, source: "modules_fallback" });
  } catch (err: any) {
    console.error("POST /api/b2b/clients error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    const auth = await authenticateRequest(req, { requireAdmin: true });
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user: caller, supa } = auth;
    const body = await req.json().catch(() => ({}));
    const { id, name, phone, address, linked_business_id } = body;

    if (body.business_id && body.business_id !== "default" && body.business_id !== caller.businessId) {
      return NextResponse.json(
        { error: "Forbidden: Cannot update clients for another business." },
        { status: 403 }
      );
    }

    const business_id = caller.businessId;

    if (!id || !name?.trim()) {
      return NextResponse.json({ error: "id and name are required" }, { status: 400 });
    }

    const updatedClient = {
      id,
      name: name.trim(),
      phone: phone?.trim() || "",
      address: address?.trim() || "",
      business_id: linked_business_id || undefined,
    };

    // 1. Try table update (and propagate name changes to dispatches & payments so unpaid slips are never orphaned)
    const { data: prevClient } = await supa
      .from("b2b_clients")
      .select("name")
      .eq("id", id)
      .eq("business_id", business_id)
      .maybeSingle();

    const { data: updatedRows, error: tableError } = await supa
      .from("b2b_clients")
      .update({
        name: updatedClient.name,
        phone: updatedClient.phone,
        address: updatedClient.address,
        linked_business_id: linked_business_id || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("business_id", business_id)
      .select("id");

    const oldName = String(prevClient?.name || "").trim();
    if (oldName && oldName.toLowerCase() !== updatedClient.name.toLowerCase()) {
      await Promise.all([
        supa
          .from("b2b_dispatches")
          .update({ client_name: updatedClient.name })
          .eq("business_id", business_id)
          .eq("client_id", id),
        supa
          .from("b2b_dispatches")
          .update({ client_name: updatedClient.name })
          .eq("business_id", business_id)
          .ilike("client_name", oldName),
        supa
          .from("b2b_payments")
          .update({ client_name: updatedClient.name })
          .eq("business_id", business_id)
          .ilike("client_name", oldName),
      ]);
    }

    if (!tableError && Array.isArray(updatedRows) && updatedRows.length > 0) {
      return NextResponse.json({ ok: true, client: updatedClient, source: "table" });
    }

    // 2. Fallback: business_private_store._b2b_clients -> businesses.enabled_modules._b2b_clients
    const { data: biz } = await supa
      .from("businesses")
      .select("enabled_modules")
      .eq("id", business_id)
      .maybeSingle();

    const existingRaw = await readPrivateStoreKey<any[]>(
      supa,
      business_id,
      "_b2b_clients",
      biz?.enabled_modules?._b2b_clients
    );
    const existing: any[] = Array.isArray(existingRaw) ? existingRaw : [];
    const updatedList = existing.map((c) => (c.id === id ? updatedClient : c));

    const { error: privateErr } = await supa.from("business_private_store").upsert(
      {
        business_id,
        key: "_b2b_clients",
        data: updatedList,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "business_id,key" }
    );

    if (privateErr) {
      const nextModules = {
        ...(biz?.enabled_modules || {}),
        _b2b_clients: updatedList,
      };
      const { error: updateError } = await supa
        .from("businesses")
        .update({ enabled_modules: nextModules })
        .eq("id", business_id);

      if (updateError) {
        return NextResponse.json({ error: updateError.message }, { status: 500 });
      }
    }

    return NextResponse.json({ ok: true, client: updatedClient, clients: updatedList, source: "modules_fallback" });
  } catch (err: any) {
    console.error("PUT /api/b2b/clients error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await authenticateRequest(req, { requireAdmin: true });
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user: caller, supa } = auth;
    const { searchParams } = new URL(req.url);
    const requestedBizId = searchParams.get("business_id");
    const id = searchParams.get("id");

    if (requestedBizId && requestedBizId !== "default" && requestedBizId !== caller.businessId) {
      return NextResponse.json(
        { error: "Forbidden: Cannot delete clients of another business." },
        { status: 403 }
      );
    }

    const businessId = caller.businessId;

    if (!id) {
      return NextResponse.json({ error: "id is required" }, { status: 400 });
    }

    // 1. Try table delete
    const { data: deletedRows, error: tableError } = await supa
      .from("b2b_clients")
      .delete()
      .eq("id", id)
      .eq("business_id", businessId)
      .select("id");

    // 2. Also remove from business_private_store / enabled_modules._b2b_clients so fallback clients don't reappear
    const { data: biz } = await supa
      .from("businesses")
      .select("enabled_modules")
      .eq("id", businessId)
      .maybeSingle();

    const existingRaw = await readPrivateStoreKey<any[]>(
      supa,
      businessId,
      "_b2b_clients",
      biz?.enabled_modules?._b2b_clients
    );
    const existing: any[] = Array.isArray(existingRaw) ? existingRaw : [];
    const filtered = existing.filter((c) => c.id !== id);
    if (filtered.length !== existing.length) {
      const { error: privateErr } = await supa.from("business_private_store").upsert(
        {
          business_id: businessId,
          key: "_b2b_clients",
          data: filtered,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "business_id,key" }
      );
      if (privateErr) {
        await supa
          .from("businesses")
          .update({ enabled_modules: { ...(biz?.enabled_modules || {}), _b2b_clients: filtered } })
          .eq("id", businessId);
      }
    }

    if (!tableError && Array.isArray(deletedRows) && deletedRows.length > 0) {
      return NextResponse.json({ ok: true, deletedId: id, source: "table" });
    }
    return NextResponse.json({ ok: true, deletedId: id, clients: filtered, source: "modules_fallback" });
  } catch (err: any) {
    console.error("DELETE /api/b2b/clients error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
