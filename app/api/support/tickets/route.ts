import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { resolveRequestHostname } from "@/lib/tenant/hostnameResolver";
import { logAuditEvent, extractClientMetadata } from "@/lib/services/auditLogger";
import { notifySupportTicketResolved } from "@/lib/email/supportNotificationService";

export const dynamic = "force-dynamic";

// GET: Fetch support tickets (Super Admin on app.* gets all with AAL2; Store Admin on <slug>.* gets their own)
export async function GET(request: Request) {
  try {
    const hostRes = resolveRequestHostname(request);
    const auth =
      hostRes.kind === "platform_admin"
        ? await authenticateRequest(request, { requireSuperAdmin: true })
        : await authenticateRequest(request, { requireAdmin: true });
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user: caller, supa } = auth;
    const { searchParams } = new URL(request.url);
    const filterStatus = searchParams.get("status");
    const targetBusinessId = searchParams.get("businessId");

    let query = supa
      .from("support_tickets")
      .select("*, businesses(name, slug)")
      .order("created_at", { ascending: false });

    if (!caller.isSuperAdmin) {
      // Store admins/staff are strictly limited to their own business
      query = query.eq("business_id", caller.businessId);
    } else if (targetBusinessId) {
      query = query.eq("business_id", targetBusinessId);
    }

    if (filterStatus && filterStatus !== "all") {
      query = query.eq("status", filterStatus);
    }

    const { data: tickets, error } = await query;

    if (error) {
      // If table is not yet created in Supabase SQL editor, return empty array gracefully
      return NextResponse.json({
        tickets: [],
        warning: "Support tickets table migration pending in Supabase.",
      });
    }

    return NextResponse.json({
      tickets: tickets || [],
      total: (tickets || []).length,
      openCount: (tickets || []).filter((t: any) => t.status === "open" || t.status === "in_progress").length,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Internal server error" }, { status: 500 });
  }
}

// POST: Store Admin/Staff raises a new issue / bug report to CounterCub
export async function POST(request: Request) {
  try {
    const auth = await authenticateRequest(request);
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user: caller, supa } = auth;

    if (!caller.isAdmin && !caller.isSuperAdmin) {
      return NextResponse.json({ error: "Unauthorized. Only store administrators can raise issues to CounterCub." }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const {
      title,
      description,
      category = "bug",
      priority = "medium",
      attachmentUrl,
      creatorName,
    } = body;

    if (!title?.trim()) {
      return NextResponse.json({ error: "Issue title is required." }, { status: 400 });
    }
    if (!description?.trim()) {
      return NextResponse.json({ error: "Issue description is required." }, { status: 400 });
    }

    // Generate readable Ticket ID e.g. SP-49281
    const randomSuffix = Math.floor(10000 + Math.random() * 90000);
    const ticketNumber = `SP-${randomSuffix}`;

    const newTicket = {
      ticket_number: ticketNumber,
      business_id: caller.businessId,
      created_by_user_id: caller.id,
      creator_email: caller.email,
      creator_name: creatorName || caller.email.split("@")[0],
      title: title.trim(),
      description: description.trim(),
      category: category || "bug",
      priority: priority || "medium",
      status: "open",
      attachment_url: attachmentUrl || null,
    };

    const { data: ticket, error: insertErr } = await supa
      .from("support_tickets")
      .insert(newTicket)
      .select("*, businesses(name, slug)")
      .single();

    if (insertErr) {
      return NextResponse.json(
        { error: `Failed to create support ticket: ${insertErr.message}` },
        { status: 500 }
      );
    }

    // Log Audit Event
    const clientMeta = extractClientMetadata(request);
    await logAuditEvent({
      businessId: caller.businessId,
      actorId: caller.id,
      actorEmail: caller.email,
      action: "USER_UPDATED", // general update action
      targetType: "support_ticket",
      targetId: ticket?.id,
      details: {
        ticketNumber,
        title: title.trim(),
        priority,
        category,
      },
      ...clientMeta,
    });

    return NextResponse.json({
      ok: true,
      ticket,
      ticketNumber,
      message: "Your issue has been reported directly to CounterCub support.",
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Internal server error" }, { status: 500 });
  }
}

// PATCH: Update ticket status or resolution notes (Super Admin on app.* with AAL2, or Store Admin on own workspace)
export async function PATCH(request: Request) {
  try {
    const hostRes = resolveRequestHostname(request);
    const auth =
      hostRes.kind === "platform_admin"
        ? await authenticateRequest(request, { requireSuperAdmin: true })
        : await authenticateRequest(request, { requireAdmin: true });
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user: caller, supa } = auth;
    if (!caller.isAdmin && !caller.isSuperAdmin) {
      return NextResponse.json(
        { error: "Unauthorized. Only store administrators or Super Admins can update support tickets." },
        { status: 403 }
      );
    }
    const body = await request.json().catch(() => ({}));
    const { ticketId, status, resolutionNotes } = body;

    if (!ticketId) {
      return NextResponse.json({ error: "ticketId is required." }, { status: 400 });
    }

    // Fetch prior ticket state to detect non-resolved -> resolved transitions accurately
    let priorQuery = supa
      .from("support_tickets")
      .select("id, status, ticket_number, title, business_id, resolution_notes")
      .eq("id", ticketId);
    if (!caller.isSuperAdmin) {
      priorQuery = priorQuery.eq("business_id", caller.businessId);
    }
    const { data: priorTicket } = await priorQuery.maybeSingle();

    const nowIso = new Date().toISOString();
    const updates: any = { updated_at: nowIso };
    if (status) updates.status = status;
    if (resolutionNotes !== undefined) updates.resolution_notes = resolutionNotes;

    let updateQuery = supa
      .from("support_tickets")
      .update(updates)
      .eq("id", ticketId);

    // If not super admin, ensure caller can only touch their own business tickets
    if (!caller.isSuperAdmin) {
      updateQuery = updateQuery.eq("business_id", caller.businessId);
    }

    const { data, error } = await updateQuery.select("*").single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // Send Support Issue Resolved email ONLY when Super Admin transitions non-resolved -> resolved
    if (
      caller.isSuperAdmin &&
      priorTicket &&
      priorTicket.status !== "resolved" &&
      status === "resolved"
    ) {
      await notifySupportTicketResolved(supa, {
        ticketId: data.id,
        ticketNumber: data.ticket_number || priorTicket.ticket_number || data.id,
        businessId: data.business_id,
        title: data.title || priorTicket.title || "Support Request",
        resolutionNotes:
          resolutionNotes !== undefined ? resolutionNotes : data.resolution_notes,
        resolvedAtIso: nowIso,
      });
    }

    return NextResponse.json({ ok: true, ticket: data });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Internal server error" }, { status: 500 });
  }
}
