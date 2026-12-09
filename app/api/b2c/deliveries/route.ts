import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import {
  calculateNextEmptyJars,
  normalizeB2CCustomer,
  normalizeB2CDelivery,
  settleDeliveryWithWallet,
  type B2CPaymentMode,
} from "@/lib/services/b2cEngine";
import { applyChannelInventorySaleDeduction } from "@/lib/services/serverChannelInventory";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const auth = await authenticateRequest(req);
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user: caller, supa } = auth;
    const body = await req.json().catch(() => ({}));

    if (body.business_id && body.business_id !== "default" && body.business_id !== caller.businessId) {
      return NextResponse.json(
        { error: "Forbidden: Cannot create B2C deliveries for another business." },
        { status: 403 }
      );
    }

    const businessId = caller.businessId;
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > 200) {
      return NextResponse.json(
        { error: "Deliveries must include between 1 and 200 line items." },
        { status: 400 }
      );
    }

    const items = [];
    for (const raw of rawItems) {
      const qty = Number(raw?.qty);
      const rate = Number(raw?.rate);
      if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(rate) || rate < 0) {
        return NextResponse.json(
          { error: "Each item must have a positive quantity and non-negative rate." },
          { status: 400 }
        );
      }
      items.push({
        ...raw,
        qty,
        rate,
        amount: Math.round(qty * rate * 100) / 100,
      });
    }

    const totalAmount = items.reduce((sum, it) => sum + it.amount, 0);
    if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
      return NextResponse.json(
        { error: "Delivery total amount must be greater than zero." },
        { status: 400 }
      );
    }

    const paymentMode: B2CPaymentMode =
      body.payment_mode === "cash" ||
      body.payment_mode === "upi" ||
      body.payment_mode === "khata" ||
      body.payment_mode === "wallet"
        ? body.payment_mode
        : "khata";

    const containersDelivered = Math.max(
      0,
      Math.round(
        body.containers_delivered !== undefined
          ? Number(body.containers_delivered)
          : items
              .filter((it: any) => Boolean(it.is_returnable))
              .reduce((sum: number, it: any) => sum + (Number(it.qty) || 0), 0)
      )
    );
    const containersReturned = Math.max(0, Math.round(Number(body.containers_returned) || 0));

    const clientId = String(body.client_id || "walk-in");
    const isRegisteredCustomer = clientId !== "walk-in" && clientId.trim() !== "";
    if (!isRegisteredCustomer && paymentMode === "khata") {
      return NextResponse.json(
        { error: "Walk-in sales must be paid via Cash or UPI." },
        { status: 400 }
      );
    }

    // Load current customer state (if registered) to compute wallet & container updates
    let existingCustomer: ReturnType<typeof normalizeB2CCustomer> | null = null;
    let useModulesFallback = false;

    if (isRegisteredCustomer) {
      const { data: custRow, error: custErr } = await supa
        .from("b2b_clients")
        .select("*")
        .eq("id", clientId)
        .eq("business_id", businessId)
        .eq("channel", "b2c")
        .maybeSingle();

      if (custErr) {
        useModulesFallback = true;
      } else if (custRow) {
        existingCustomer = normalizeB2CCustomer(custRow);
      }
    }

    if (body.id && !useModulesFallback) {
      const { data: existingDisp, error: dispLookupErr } = await supa
        .from("b2b_dispatches")
        .select("*")
        .eq("id", String(body.id))
        .eq("business_id", businessId)
        .maybeSingle();
      if (dispLookupErr) {
        useModulesFallback = true;
      } else if (existingDisp) {
        return NextResponse.json({
          ok: true,
          delivery: normalizeB2CDelivery(existingDisp),
          customer: existingCustomer,
          duplicate: true,
          source: "relational_tables",
        });
      }
    }

    let bizModulesCache: Record<string, any> | null = null;
    if (useModulesFallback) {
      const { data: biz } = await supa
        .from("businesses")
        .select("enabled_modules")
        .eq("id", businessId)
        .maybeSingle();
      bizModulesCache = biz?.enabled_modules || {};
      if (isRegisteredCustomer && Array.isArray(bizModulesCache?._b2c_clients)) {
        const found = bizModulesCache._b2c_clients.find((c: any) => c.id === clientId);
        if (found) existingCustomer = normalizeB2CCustomer(found);
      }
    }

    const settlement = settleDeliveryWithWallet({
      totalAmount,
      paymentMode,
      currentWalletBalance: existingCustomer?.b2c_meta.wallet_balance || 0,
    });

    const nextEmptyJars = existingCustomer
      ? calculateNextEmptyJars(
          existingCustomer.b2c_meta.empty_jars_held,
          containersDelivered,
          containersReturned
        )
      : 0;

    const delivery = normalizeB2CDelivery({
      id: body.id || `b2c-del-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      slip_number: body.slip_number || `B2C-${Date.now().toString().slice(-5)}`,
      date: body.date || new Date().toISOString().slice(0, 10),
      client_id: clientId,
      client_name: body.client_name || existingCustomer?.name || "Walk-in Customer",
      client_phone: body.client_phone || existingCustomer?.phone || "",
      client_address: body.client_address || existingCustomer?.address || "",
      items,
      total_amount: totalAmount,
      paid_amount: settlement.paidAmount,
      balance_due: settlement.balanceDue,
      status: settlement.status,
      notes: body.notes || "",
      b2c_meta: {
        containers_delivered: containersDelivered,
        containers_returned: containersReturned,
        paid_via_wallet: settlement.paidViaWallet,
        payment_mode: settlement.paidViaWallet > 0 && settlement.balanceDue <= 0 ? "wallet" : paymentMode,
        area_zone: body.area_zone || existingCustomer?.b2c_meta.area_zone || "",
        flat_no: body.flat_no || existingCustomer?.b2c_meta.flat_no || "",
      },
    });

    const updatedCustomer = existingCustomer
      ? {
          ...existingCustomer,
          b2c_meta: {
            ...existingCustomer.b2c_meta,
            empty_jars_held: nextEmptyJars,
            wallet_balance: settlement.nextWalletBalance,
          },
        }
      : null;

    if (!useModulesFallback) {
      const { error: dispErr } = await supa.from("b2b_dispatches").upsert(
        {
          id: delivery.id,
          business_id: businessId,
          slip_number: delivery.slip_number,
          date: delivery.date,
          client_id: delivery.client_id,
          client_name: delivery.client_name,
          client_phone: delivery.client_phone,
          client_address: delivery.client_address,
          items: delivery.items,
          subtotal: delivery.total_amount,
          tax_amount: 0,
          total_amount: delivery.total_amount,
          paid_amount: delivery.paid_amount,
          balance_due: delivery.balance_due,
          status: delivery.status === "paid" ? "paid" : "pending",
          delivery_status: "delivered",
          notes: delivery.notes || "",
          channel: "b2c",
          b2c_meta: delivery.b2c_meta,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      );

      if (!dispErr) {
        if (updatedCustomer) {
          await supa
            .from("b2b_clients")
            .update({
              b2c_meta: updatedCustomer.b2c_meta,
              updated_at: new Date().toISOString(),
            })
            .eq("id", updatedCustomer.id)
            .eq("business_id", businessId)
            .eq("channel", "b2c");
        }

        await applyChannelInventorySaleDeduction({
          supa,
          businessId,
          channel: "b2c",
          items: delivery.items,
        });

        return NextResponse.json({
          ok: true,
          delivery,
          customer: updatedCustomer,
          source: "relational_tables",
        });
      }
    }

    // Dual-engine fallback
    const safeMods: Record<string, any> =
      bizModulesCache ??
      (
        await supa
          .from("businesses")
          .select("enabled_modules")
          .eq("id", businessId)
          .maybeSingle()
      ).data?.enabled_modules ??
      {};

    const b2cData = safeMods._b2c_data || {};
    const existingDeliveries: any[] = Array.isArray(b2cData.deliveries) ? b2cData.deliveries : [];
    const existingMatch = existingDeliveries.find((d) => d.id === delivery.id);
    if (existingMatch) {
      return NextResponse.json({
        ok: true,
        delivery: normalizeB2CDelivery(existingMatch),
        customer: existingCustomer,
        duplicate: true,
        source: "modules_fallback",
      });
    }

    const nextDeliveries = [delivery, ...existingDeliveries];

    const existingClients: any[] = Array.isArray(safeMods._b2c_clients)
      ? safeMods._b2c_clients
      : [];
    const nextClients = updatedCustomer
      ? existingClients.map((c) => (c.id === updatedCustomer.id ? updatedCustomer : c))
      : existingClients;

    const { error: modErr } = await supa
      .from("businesses")
      .update({
        enabled_modules: {
          ...safeMods,
          _b2c_clients: nextClients,
          _b2c_data: {
            ...b2cData,
            deliveries: nextDeliveries,
          },
        },
      })
      .eq("id", businessId);

    if (modErr) {
      return NextResponse.json({ error: modErr.message }, { status: 500 });
    }

    await applyChannelInventorySaleDeduction({
      supa,
      businessId,
      channel: "b2c",
      items: delivery.items,
    });

    return NextResponse.json({
      ok: true,
      delivery,
      customer: updatedCustomer,
      source: "modules_fallback",
    });
  } catch (err: any) {
    console.error("POST /api/b2c/deliveries error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
