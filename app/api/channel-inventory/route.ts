import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { redactCost, redactMaterials } from "@/lib/auth/financialRedaction";
import {
  applyMaterialRestock,
  computeWasteDeductions,
  normalizeChannelMaterial,
  normalizeChannelRecipe,
  type ChannelMaterial,
  type ChannelProductRecipe,
  type ChannelWasteLog,
  type InventoryChannel,
} from "@/lib/services/channelInventoryEngine";
import {
  getChannelInventoryFallbackKey,
  getChannelInventoryFlagKey,
  loadChannelInventorySnapshot,
  loadChannelProductsForInventory,
  persistUpdatedMaterials,
} from "@/lib/services/serverChannelInventory";

export const dynamic = "force-dynamic";

function parseChannel(raw: string | null | undefined): InventoryChannel {
  if (raw === "pos") return "pos";
  return raw === "b2c" ? "b2c" : "b2b";
}

export async function GET(req: Request) {
  try {
    const auth = await authenticateRequest(req);
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user, supa } = auth;
    const { searchParams } = new URL(req.url);
    const channel = parseChannel(searchParams.get("channel"));
    const requestedBizId = searchParams.get("business_id");

    if (requestedBizId && requestedBizId !== "default" && requestedBizId !== user.businessId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const isAdmin = Boolean(user.isAdmin || user.isSuperAdmin);
    const snapshot = await loadChannelInventorySnapshot(supa, user.businessId, channel, isAdmin);
    return NextResponse.json({
      ok: true,
      channel,
      enabled: snapshot.enabled,
      source: snapshot.source,
      materials: isAdmin ? snapshot.materials : redactMaterials(snapshot.materials),
      recipes: snapshot.recipes,
      wasteLogs: isAdmin
        ? snapshot.wasteLogs
        : snapshot.wasteLogs.map((w) => redactCost(w)),
    });
  } catch (err: any) {
    console.error("GET /api/channel-inventory error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");
    const channel = parseChannel(body.channel);

    const auth = await authenticateRequest(req, { requireAdmin: true });
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user, supa } = auth;
    const businessId = user.businessId;
    const snapshot = await loadChannelInventorySnapshot(supa, businessId, channel, true);
    const fallbackKey = getChannelInventoryFallbackKey(channel);
    const flagKey = getChannelInventoryFlagKey(channel);

    // 1. Toggle Inventory ON/OFF for this channel (Admin/Owner only)
    if (action === "toggle_mode") {
      const nextEnabled = Boolean(body.enabled);
      const { error } = await supa
        .from("businesses")
        .update({
          enabled_modules: {
            ...snapshot.enabledModules,
            [flagKey]: nextEnabled,
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", businessId);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ ok: true, channel, enabled: nextEnabled });
    }

    // Helper for JSONB fallback writes (prefers admin-only business_private_store)
    const saveFallbackSection = async (patch: Record<string, any>) => {
      const prevSection = snapshot.enabledModules[fallbackKey] || {};
      const nextBlob = {
        ...prevSection,
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      const { error: privateErr } = await supa.from("business_private_store").upsert(
        {
          business_id: businessId,
          key: fallbackKey,
          data: nextBlob,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "business_id,key" }
      );
      if (!privateErr) return;

      const { error } = await supa
        .from("businesses")
        .update({
          enabled_modules: {
            ...snapshot.enabledModules,
            [fallbackKey]: nextBlob,
          },
        })
        .eq("id", businessId);
      if (error) throw new Error(error.message);
    };

    // 2. Create or update a raw material / packaging / ready_item
    if (action === "upsert_material") {
      const material = normalizeChannelMaterial(
        {
          ...body.material,
          id: body.material?.id || `mat-${channel}-${Date.now()}`,
          business_id: businessId,
          channel,
          is_active: true,
        },
        channel
      );

      if (!material.name) {
        return NextResponse.json({ error: "Material name is required" }, { status: 400 });
      }

      if (snapshot.source === "relational_tables") {
        const { data, error } = await supa
          .from("channel_inventory_materials")
          .upsert(
            {
              id: material.id,
              business_id: businessId,
              channel,
              name: material.name,
              kind: material.kind,
              unit: material.unit,
              cost_per_unit: material.cost_per_unit,
              current_stock: material.current_stock,
              low_stock_level: material.low_stock_level,
              linked_product_id: material.linked_product_id || null,
              is_active: true,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "id" }
          )
          .select()
          .maybeSingle();

        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        return NextResponse.json({
          ok: true,
          material: normalizeChannelMaterial(data || material, channel),
        });
      }

      const prevList: ChannelMaterial[] = snapshot.enabledModules[fallbackKey]?.materials || [];
      const exists = prevList.some((m) => m.id === material.id);
      const nextList = exists
        ? prevList.map((m) => (m.id === material.id ? material : m))
        : [material, ...prevList];
      await saveFallbackSection({ materials: nextList });
      return NextResponse.json({ ok: true, material });
    }

    // 3. Restock a material (adds qty + updates weighted-average unit cost if bill/cost given)
    if (action === "restock_material") {
      const materialId = String(body.material_id || "");
      const target = snapshot.materials.find((m) => m.id === materialId);
      if (!target) {
        return NextResponse.json({ error: "Material not found" }, { status: 404 });
      }

      const updated = applyMaterialRestock({
        material: target,
        addedQty: Number(body.added_qty) || 0,
        totalBillPaid: body.total_bill !== undefined ? Number(body.total_bill) : undefined,
        unitCostOverride:
          body.unit_cost !== undefined ? Number(body.unit_cost) : undefined,
      });

      await persistUpdatedMaterials({
        supa,
        businessId,
        channel,
        snapshot,
        updatedMaterials: snapshot.materials.map((m) => (m.id === updated.id ? updated : m)),
        changedIds: [updated.id],
      });

      return NextResponse.json({ ok: true, material: updated });
    }

    // 4. Save per-product inventory setup (none | recipe | ready_stock)
    if (action === "save_product_setup") {
      const productId = String(body.product_id || "").trim();
      if (!productId) {
        return NextResponse.json({ error: "product_id is required" }, { status: 400 });
      }

      const existingRecipe = snapshot.recipes.find((r) => r.product_id === productId);
      const recipe = normalizeChannelRecipe(
        {
          id: existingRecipe?.id || `rec-${channel}-${productId}`,
          business_id: businessId,
          channel,
          product_id: productId,
          tracking_mode: body.tracking_mode,
          batch_yield:
            body.batch_yield !== undefined ? body.batch_yield : existingRecipe?.batch_yield,
          ingredients:
            body.ingredients !== undefined ? body.ingredients : existingRecipe?.ingredients,
        },
        channel
      );

      let savedReadyMaterial: ChannelMaterial | null = null;

      if (recipe.tracking_mode === "ready_stock") {
        const existingReady = snapshot.materials.find(
          (m) => m.kind === "ready_item" && m.linked_product_id === productId
        );
        savedReadyMaterial = normalizeChannelMaterial(
          {
            id: existingReady?.id || `ready-${channel}-${productId}`,
            business_id: businessId,
            channel,
            name: String(body.product_name || existingReady?.name || "Ready Product"),
            kind: "ready_item",
            unit: String(body.product_unit || existingReady?.unit || "pcs"),
            cost_per_unit:
              body.ready_cost !== undefined
                ? Number(body.ready_cost)
                : (existingReady?.cost_per_unit ?? 0),
            current_stock:
              body.ready_stock !== undefined
                ? Number(body.ready_stock)
                : (existingReady?.current_stock ?? 0),
            low_stock_level:
              body.ready_low_level !== undefined
                ? Number(body.ready_low_level)
                : (existingReady?.low_stock_level ?? 5),
            linked_product_id: productId,
            is_active: true,
          },
          channel
        );
      }

      if (snapshot.source === "relational_tables") {
        const { error: recErr } = await supa.from("channel_product_recipes").upsert(
          {
            id: recipe.id,
            business_id: businessId,
            channel,
            product_id: recipe.product_id,
            tracking_mode: recipe.tracking_mode,
            batch_yield: recipe.batch_yield,
            ingredients: recipe.ingredients,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "business_id,channel,product_id" }
        );
        if (recErr) return NextResponse.json({ error: recErr.message }, { status: 500 });

        if (savedReadyMaterial) {
          const { error: matErr } = await supa
            .from("channel_inventory_materials")
            .upsert(
              {
                id: savedReadyMaterial.id,
                business_id: businessId,
                channel,
                name: savedReadyMaterial.name,
                kind: "ready_item",
                unit: savedReadyMaterial.unit,
                cost_per_unit: savedReadyMaterial.cost_per_unit,
                current_stock: savedReadyMaterial.current_stock,
                low_stock_level: savedReadyMaterial.low_stock_level,
                linked_product_id: productId,
                is_active: true,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "id" }
            );
          if (matErr) return NextResponse.json({ error: matErr.message }, { status: 500 });
        }

        return NextResponse.json({ ok: true, recipe, readyMaterial: savedReadyMaterial });
      }

      const prevRecipes: ChannelProductRecipe[] =
        snapshot.enabledModules[fallbackKey]?.recipes || [];
      const nextRecipes = prevRecipes.some((r) => r.product_id === productId)
        ? prevRecipes.map((r) => (r.product_id === productId ? recipe : r))
        : [recipe, ...prevRecipes];

      let nextMaterials: ChannelMaterial[] =
        snapshot.enabledModules[fallbackKey]?.materials || [];
      if (savedReadyMaterial) {
        const idx = nextMaterials.findIndex((m) => m.id === savedReadyMaterial!.id);
        nextMaterials =
          idx >= 0
            ? nextMaterials.map((m) => (m.id === savedReadyMaterial!.id ? savedReadyMaterial! : m))
            : [savedReadyMaterial, ...nextMaterials];
      }

      await saveFallbackSection({ recipes: nextRecipes, materials: nextMaterials });
      return NextResponse.json({ ok: true, recipe, readyMaterial: savedReadyMaterial });
    }

    // 5. Log Wastage / Spoilage (deducts stock floored at 0 & records rupee loss)
    if (action === "log_waste") {
      const targetType = body.target_type === "product" ? "product" : "material";
      const targetId = String(body.target_id || "");
      const quantity = Math.max(0, Number(body.quantity) || 0);
      if (!targetId || quantity <= 0) {
        return NextResponse.json({ error: "Target and positive quantity are required" }, { status: 400 });
      }

      const products = await loadChannelProductsForInventory(
        supa,
        businessId,
        channel,
        snapshot.enabledModules
      );

      const { updatedMaterials, costLoss, unit, targetName } = computeWasteDeductions({
        materials: snapshot.materials,
        recipes: snapshot.recipes,
        products,
        targetType,
        targetId,
        quantity,
      });

      const wasteEntry: ChannelWasteLog = {
        id: `waste-${channel}-${Date.now()}`,
        business_id: businessId,
        channel,
        date: String(body.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
        target_type: targetType,
        target_id: targetId,
        target_name: targetName,
        quantity,
        unit,
        cost_loss: costLoss,
        reason: String(body.reason || "Expired").trim() || "Expired",
        notes: String(body.notes || "").trim(),
        created_at: new Date().toISOString(),
      };

      const changedIds = updatedMaterials
        .filter((m, idx) => m.current_stock !== snapshot.materials[idx]?.current_stock)
        .map((m) => m.id);

      if (snapshot.source === "relational_tables") {
        await persistUpdatedMaterials({
          supa,
          businessId,
          channel,
          snapshot,
          updatedMaterials,
          changedIds,
        });
        const { error: wErr } = await supa.from("channel_waste_logs").insert(wasteEntry);
        if (wErr) return NextResponse.json({ error: wErr.message }, { status: 500 });
        return NextResponse.json({ ok: true, wasteLog: wasteEntry });
      }

      const prevWaste: ChannelWasteLog[] =
        snapshot.enabledModules[fallbackKey]?.wasteLogs || [];
      const updatedMap = new Map(updatedMaterials.map((m) => [m.id, m]));
      const rawMats: any[] = snapshot.enabledModules[fallbackKey]?.materials || [];
      await saveFallbackSection({
        materials: rawMats.map((m: any) => updatedMap.get(m.id) || m),
        wasteLogs: [wasteEntry, ...prevWaste],
      });
      return NextResponse.json({ ok: true, wasteLog: wasteEntry });
    }

    return NextResponse.json({ error: `Unsupported action: ${action}` }, { status: 400 });
  } catch (err: any) {
    console.error("POST /api/channel-inventory error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await authenticateRequest(req, { requiredPermission: "inventory:write" });
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user, supa } = auth;
    const { searchParams } = new URL(req.url);
    const channel = parseChannel(searchParams.get("channel"));
    const kind = searchParams.get("kind"); // "material" | "waste"
    const id = searchParams.get("id");

    if (!id || (kind !== "material" && kind !== "waste")) {
      return NextResponse.json({ error: "kind ('material'|'waste') and id are required" }, { status: 400 });
    }

    const businessId = user.businessId;
    const snapshot = await loadChannelInventorySnapshot(supa, businessId, channel);
    const fallbackKey = getChannelInventoryFallbackKey(channel);

    if (snapshot.source === "relational_tables") {
      if (kind === "material") {
        const { error } = await supa
          .from("channel_inventory_materials")
          .update({ is_active: false, updated_at: new Date().toISOString() })
          .eq("id", id)
          .eq("business_id", businessId)
          .eq("channel", channel);
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      } else {
        const { error } = await supa
          .from("channel_waste_logs")
          .delete()
          .eq("id", id)
          .eq("business_id", businessId)
          .eq("channel", channel);
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ ok: true });
    }

    const prev = snapshot.enabledModules[fallbackKey] || {};
    const nextPatch =
      kind === "material"
        ? {
            materials: (prev.materials || []).map((m: any) =>
              m.id === id ? { ...m, is_active: false } : m
            ),
          }
        : {
            wasteLogs: (prev.wasteLogs || []).filter((w: any) => w.id !== id),
          };

    const { error } = await supa
      .from("businesses")
      .update({
        enabled_modules: {
          ...snapshot.enabledModules,
          [fallbackKey]: {
            ...prev,
            ...nextPatch,
            updatedAt: new Date().toISOString(),
          },
        },
      })
      .eq("id", businessId);

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    console.error("DELETE /api/channel-inventory error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
