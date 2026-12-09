import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { normalizeB2CCustomer, normalizeB2CDelivery } from "@/lib/services/b2cEngine";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const auth = await authenticateRequest(req);
    if ("errorResponse" in auth) return auth.errorResponse;

    const { user: caller, supa } = auth;
    const body = await req.json().catch(() => ({}));

    if (body.business_id && body.business_id !== "default" && body.business_id !== caller.businessId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const businessId = caller.businessId;
    const clientId = String(body.client_id || "");
    const clientName = String(body.client_name || "Customer");
    const amount = Math.max(0, Number(body.amount) || 0);
    const paymentMethod = String(body.payment_method || "UPI");
    const type: "khata_collection" | "wallet_topup" =
      body.type === "wallet_topup" ? "wallet_topup" : "khata_collection";
    const notes = String(body.notes || "");

    if (!clientId || amount <= 0) {
      return NextResponse.json(
        { error: "Valid customer and positive amount are required" },
        { status: 400 }
      );
    }

    const paymentRecord = {
      id: body.id || `b2c-pay-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      date: body.date || new Date().toISOString().slice(0, 10),
      client_id: clientId,
      client_name: clientName,
      amount,
      payment_method: paymentMethod,
      type,
      notes,
      created_at: new Date().toISOString(),
    };

    // 1. Try relational tables
    const { error: payErr } = await supa.from("b2b_payments").insert({
      id: paymentRecord.id,
      business_id: businessId,
      date: paymentRecord.date,
      client_id: clientId,
      client_name: clientName,
      amount,
      payment_method: paymentMethod,
      notes,
      channel: "b2c",
      b2c_meta: { type },
    });

    if (payErr?.code === "23505") {
      return NextResponse.json({
        ok: true,
        payment: paymentRecord,
        duplicate: true,
        source: "relational_tables",
      });
    }

    if (!payErr) {
      const { error: rpcErr } = await supa.rpc("apply_b2c_payment_atomic", {
        p_business_id: businessId,
        p_client_id: clientId,
        p_amount: amount,
        p_type: type,
      });

      const isRpcMissing =
        rpcErr &&
        (rpcErr.code === "42883" ||
          rpcErr.code === "PGRST202" ||
          rpcErr.message?.includes("apply_b2c_payment_atomic"));

      if (rpcErr && !isRpcMissing) {
        return NextResponse.json({ error: rpcErr.message }, { status: 500 });
      }

      if (isRpcMissing) {
        if (type === "wallet_topup") {
          const { data: custRow } = await supa
            .from("b2b_clients")
            .select("*")
            .eq("id", clientId)
            .eq("business_id", businessId)
            .eq("channel", "b2c")
            .maybeSingle();

          if (custRow) {
            const cust = normalizeB2CCustomer(custRow);
            await supa
              .from("b2b_clients")
              .update({
                b2c_meta: {
                  ...cust.b2c_meta,
                  wallet_balance: cust.b2c_meta.wallet_balance + amount,
                },
                updated_at: new Date().toISOString(),
              })
              .eq("id", clientId)
              .eq("business_id", businessId)
              .eq("channel", "b2c");
          }
        } else {
          // FIFO settle unpaid B2C deliveries for this customer; overflow goes to prepaid wallet
          const { data: unpaidRows } = await supa
            .from("b2b_dispatches")
            .select("*")
            .eq("business_id", businessId)
            .eq("channel", "b2c")
            .eq("client_id", clientId)
            .neq("status", "paid")
            .order("date", { ascending: true });

          let remaining = amount;
          for (const row of unpaidRows || []) {
            if (remaining <= 0) break;
            const d = normalizeB2CDelivery(row);
            if (d.balance_due <= 0) continue;
            const apply = Math.min(remaining, d.balance_due);
            const nextPaid = d.paid_amount + apply;
            const nextDue = Math.max(0, d.balance_due - apply);
            remaining -= apply;

            await supa
              .from("b2b_dispatches")
              .update({
                paid_amount: nextPaid,
                balance_due: nextDue,
                status: nextDue <= 0 ? "paid" : "pending",
                updated_at: new Date().toISOString(),
              })
              .eq("id", d.id)
              .eq("business_id", businessId);
          }

          if (remaining > 0) {
            const { data: custRow } = await supa
              .from("b2b_clients")
              .select("*")
              .eq("id", clientId)
              .eq("business_id", businessId)
              .eq("channel", "b2c")
              .maybeSingle();
            if (custRow) {
              const cust = normalizeB2CCustomer(custRow);
              await supa
                .from("b2b_clients")
                .update({
                  b2c_meta: {
                    ...cust.b2c_meta,
                    wallet_balance: cust.b2c_meta.wallet_balance + remaining,
                  },
                  updated_at: new Date().toISOString(),
                })
                .eq("id", clientId)
                .eq("business_id", businessId);
            }
          }
        }
      }

      return NextResponse.json({ ok: true, payment: paymentRecord, source: "relational_tables" });
    }

    // 2. Dual-engine fallback
    const { data: biz } = await supa
      .from("businesses")
      .select("enabled_modules")
      .eq("id", businessId)
      .maybeSingle();

    const mods = biz?.enabled_modules || {};
    const b2cData = mods._b2c_data || {};
    const existingPayments: any[] = Array.isArray(b2cData.payments) ? b2cData.payments : [];
    const duplicatePayment = existingPayments.find((p) => p.id === paymentRecord.id);
    if (duplicatePayment) {
      return NextResponse.json({
        ok: true,
        payment: duplicatePayment,
        duplicate: true,
        source: "modules_fallback",
      });
    }
    const existingDeliveries: any[] = Array.isArray(b2cData.deliveries) ? b2cData.deliveries : [];
    const existingClients: any[] = Array.isArray(mods._b2c_clients) ? mods._b2c_clients : [];

    let nextDeliveries = [...existingDeliveries];
    let walletAdd = type === "wallet_topup" ? amount : 0;

    if (type === "khata_collection") {
      let remaining = amount;
      // FIFO oldest first
      const sortedIds = existingDeliveries
        .filter((d) => d.client_id === clientId && d.status !== "paid" && Number(d.balance_due) > 0)
        .sort((a, b) => String(a.date).localeCompare(String(b.date)))
        .map((d) => d.id);

      const updatesMap = new Map<string, any>();
      for (const dId of sortedIds) {
        if (remaining <= 0) break;
        const found = existingDeliveries.find((d) => d.id === dId);
        if (!found) continue;
        const d = normalizeB2CDelivery(found);
        const apply = Math.min(remaining, d.balance_due);
        const nextDue = Math.max(0, d.balance_due - apply);
        remaining -= apply;
        updatesMap.set(d.id, {
          ...d,
          paid_amount: d.paid_amount + apply,
          balance_due: nextDue,
          status: nextDue <= 0 ? "paid" : "unpaid",
        });
      }
      if (remaining > 0) walletAdd += remaining;
      nextDeliveries = existingDeliveries.map((d) => updatesMap.get(d.id) || d);
    }

    const nextClients =
      walletAdd > 0
        ? existingClients.map((c) => {
            if (c.id !== clientId) return c;
            const norm = normalizeB2CCustomer(c);
            return {
              ...norm,
              b2c_meta: {
                ...norm.b2c_meta,
                wallet_balance: norm.b2c_meta.wallet_balance + walletAdd,
              },
            };
          })
        : existingClients;

    const { error: modErr } = await supa
      .from("businesses")
      .update({
        enabled_modules: {
          ...mods,
          _b2c_clients: nextClients,
          _b2c_data: {
            ...b2cData,
            deliveries: nextDeliveries,
            payments: [paymentRecord, ...existingPayments],
          },
        },
      })
      .eq("id", businessId);

    if (modErr) {
      return NextResponse.json({ error: modErr.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true, payment: paymentRecord, source: "modules_fallback" });
  } catch (err: any) {
    console.error("POST /api/b2c/payments error:", err);
    return NextResponse.json({ error: err?.message || "Internal server error" }, { status: 500 });
  }
}
