import { NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/serverAuth";
import { verifySameOriginCsrf } from "@/lib/security/csrf";
import { supabaseAdmin } from "@/lib/supabaseServer";

export const dynamic = "force-dynamic";

/**
 * PATCH /api/admin-users
 * Suspends or reactivates a staff account within the caller's business while preserving
 * all historical attendance, salary, payslip, and sales records.
 * - Sets public.profiles.status ('suspended' | 'active') and suspended_at
 * - Applies/removes Supabase Auth ban_duration and revokes active sessions on suspend
 */
export async function PATCH(request: Request) {
  try {
    const csrfCheck = verifySameOriginCsrf(request);
    if (!csrfCheck.ok) {
      return NextResponse.json(
        { error: csrfCheck.reason || "Forbidden: Cross-origin request rejected." },
        { status: 403 }
      );
    }

    const auth = await authenticateRequest(request, { requireAdmin: true });
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user: caller, supa } = auth;
    const body = (await request.json().catch(() => ({}))) as {
      userId?: string;
      status?: string;
    };

    const userId = typeof body.userId === "string" ? body.userId.trim() : "";
    const nextStatus = body.status === "suspended" ? "suspended" : body.status === "active" ? "active" : null;

    if (!userId || !nextStatus) {
      return NextResponse.json(
        { error: "userId and valid status ('suspended' or 'active') are required." },
        { status: 400 }
      );
    }

    if (userId === caller.id) {
      return NextResponse.json(
        { error: "Cannot suspend your own active account." },
        { status: 400 }
      );
    }

    const { data: targetProfile, error: targetErr } = await supa
      .from("profiles")
      .select("id, email, business_id, is_super_admin")
      .eq("id", userId)
      .eq("business_id", caller.businessId)
      .maybeSingle();

    if (targetErr || !targetProfile) {
      return NextResponse.json({ error: "Target user not found in this business" }, { status: 404 });
    }

    if (targetProfile.is_super_admin) {
      return NextResponse.json(
        { error: "Forbidden: Platform Super Admin accounts cannot be suspended." },
        { status: 403 }
      );
    }

    const targetBizId = caller.businessId;
    const adminSupa = supabaseAdmin();
    const suspendedAt = nextStatus === "suspended" ? new Date().toISOString() : null;

    // 1. Update profile status (scoped strictly to targetBizId)
    let { error: updateErr } = await adminSupa
      .from("profiles")
      .update({ status: nextStatus, suspended_at: suspendedAt })
      .eq("id", userId)
      .eq("business_id", targetBizId);

    if (updateErr && updateErr.message?.toLowerCase().includes("suspended_at")) {
      const fb = await adminSupa
        .from("profiles")
        .update({ status: nextStatus })
        .eq("id", userId)
        .eq("business_id", targetBizId);
      updateErr = fb.error;
    }

    if (updateErr) {
      return NextResponse.json(
        {
          error:
            updateErr.message?.toLowerCase().includes("status")
              ? "Please apply migration 202612250001_profiles_account_status.up.sql to enable user suspension."
              : updateErr.message,
        },
        { status: 500 }
      );
    }

    // 2. Enforce access restriction at Supabase Auth layer immediately
    try {
      await adminSupa.auth.admin.updateUserById(userId, {
        ban_duration: nextStatus === "suspended" ? "876000h" : "none",
      });
      if (nextStatus === "suspended") {
        // Best-effort global session revocation so active tokens are invalidated right away
        await (adminSupa.auth.admin as unknown as { signOut?: (uid: string, scope?: string) => Promise<unknown> })
          .signOut?.(userId, "global")
          .catch(() => {});
      }
    } catch (authBanErr) {
      console.warn("Supabase Auth ban_duration update warning:", authBanErr);
    }

    // 3. Log Audit Event
    const { logAuditEvent, extractClientMetadata } = await import("@/lib/services/auditLogger");
    const clientMeta = extractClientMetadata(request);
    await logAuditEvent({
      businessId: targetBizId,
      actorId: caller.id,
      actorEmail: caller.email,
      action: nextStatus === "suspended" ? "USER_SUSPENDED" : "USER_REACTIVATED",
      targetType: "user",
      targetId: userId,
      details: {
        targetUserId: userId,
        targetEmail: targetProfile.email,
        status: nextStatus,
        updatedBy: caller.email,
      },
      ...clientMeta,
    });

    return NextResponse.json({
      ok: true,
      userId,
      status: nextStatus,
      suspended_at: suspendedAt,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "unknown" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const auth = await authenticateRequest(request, { requireAdmin: true });
    if ("errorResponse" in auth) {
      return auth.errorResponse;
    }

    const { user: caller, supa } = auth;
    const { userId } = await request.json();
    if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 });

    if (userId === caller.id) {
      return NextResponse.json({ error: "Cannot delete your own active account." }, { status: 400 });
    }

    // Verify target user belongs to caller's verified business context (fail closed on null business_id)
    const { data: targetProfile, error: targetErr } = await supa
      .from("profiles")
      .select("id, business_id, is_super_admin")
      .eq("id", userId)
      .eq("business_id", caller.businessId)
      .maybeSingle();

    if (targetErr || !targetProfile) {
      return NextResponse.json({ error: "Target user not found in this business" }, { status: 404 });
    }

    if (targetProfile.is_super_admin) {
      return NextResponse.json({ error: "Forbidden: Platform Super Admin accounts cannot be deleted." }, { status: 403 });
    }

    if (!targetProfile.business_id || targetProfile.business_id !== caller.businessId) {
      return NextResponse.json({ error: "Unauthorized: Cannot delete users belonging to another business." }, { status: 403 });
    }

    const targetBizId = caller.businessId;

    // Delete dependent operational rows strictly scoped by both user_id and business_id
    await supa.from("salary_entries").delete().eq("user_id", userId).eq("business_id", targetBizId);
    await supa.from("leaves").delete().eq("user_id", userId).eq("business_id", targetBizId);
    
    // CRITICAL (SEC-07): Do NOT delete financial ledger records in daily_sales!
    // Nullify submitter references instead of destroying historical financial entries, scoped to business_id.
    await supa
      .from("daily_sales")
      .update({ cash_submitted_by: null })
      .eq("cash_submitted_by", userId)
      .eq("business_id", targetBizId);
    await supa
      .from("daily_sales")
      .update({ upi_submitted_by: null })
      .eq("upi_submitted_by", userId)
      .eq("business_id", targetBizId);
    
    await supa.from("timesheets").delete().eq("user_id", userId).eq("business_id", targetBizId);

    // Remove the profile record strictly scoped to business_id
    const { error: profileErr } = await supa
      .from("profiles")
      .delete()
      .eq("id", userId)
      .eq("business_id", targetBizId);
    if (profileErr) {
      return NextResponse.json({ error: profileErr.message }, { status: 500 });
    }

    // Best-effort: delete the underlying Supabase Auth user now that the tenant profile is verified & removed
    try { await supabaseAdmin().auth.admin.deleteUser(userId); } catch (_) { }

    // Log Audit Event
    const { logAuditEvent, extractClientMetadata } = await import("@/lib/services/auditLogger");
    const clientMeta = extractClientMetadata(request);
    await logAuditEvent({
      businessId: targetBizId,
      actorId: caller.id,
      actorEmail: caller.email,
      action: "USER_DELETED",
      targetType: "user",
      targetId: userId,
      details: { deletedUserId: userId, deletedBy: caller.email },
      ...clientMeta,
    });

    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "unknown" }, { status: 500 });
  }
}
