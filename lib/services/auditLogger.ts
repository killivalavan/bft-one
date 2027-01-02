import { supabaseAdmin } from "@/lib/supabaseServer";

export type AuditAction =
  | "USER_CREATED"
  | "USER_INVITED"
  | "USER_UPDATED"
  | "USER_SUSPENDED"
  | "USER_REACTIVATED"
  | "USER_DELETED"
  | "PASSWORD_CHANGED"
  | "PASSWORD_RESET"
  | "PASSWORD_RESET_REQUESTED"
  | "ROLE_UPDATED"
  | "BUSINESS_CREATED"
  | "BUSINESS_UPDATED"
  | "BUSINESS_DELETED"
  | "TENANT_SWITCHED"
  | "SUPER_ADMIN_LOGIN"
  | "SUPER_ADMIN_MFA_CHALLENGE"
  | "SUPER_ADMIN_MFA_ENROLLED"
  | "SUPER_ADMIN_MFA_FAILED"
  | "SUPER_ADMIN_BOOTSTRAP"
  | "PRIVILEGE_ELEVATION_ATTEMPT"
  | "TENANT_SUSPENDED"
  | "SMART_IMPORT_EXECUTED"
  | "SMART_IMPORT_ROLLED_BACK"
  | "SUPPORT_IMPERSONATION_STARTED"
  | "SUPPORT_IMPERSONATION_REVOKED"
  | "BUSINESS_SLUG_CHANGED"
  | "SUPER_ADMIN_TEST_EMAIL_SENT"
  | "STORE_WELCOME_EMAIL_SENT"
  | "STORE_WELCOME_EMAIL_FAILED"
  | "EMAIL_TEMPLATE_MODIFIED"
  | "EMAIL_SETTINGS_UPDATED"
  | "EMAIL_MANUAL_CANCELLED"
  | "EMAIL_CAMPAIGN_CREATED"
  | "EMAIL_CAMPAIGN_SCHEDULED"
  | "EMAIL_CAMPAIGN_SENT"
  | "EMAIL_CAMPAIGN_CANCELLED"
  | "MANUAL_SUBSCRIPTION_ALERT_SENT"
  | "MANUAL_SUBSCRIPTION_ALERT_FAILED"
  | "ORDER_CANCELLED"
  | "CLIENT_FOLLOWUP_LOGGED"
  | "CLIENT_CHECKIN_EMAIL_SENT";

export interface AuditEventParams {
  businessId?: string | null;
  actorId?: string | null;
  actorEmail: string;
  action: AuditAction;
  targetType?: string;
  targetId?: string;
  details?: Record<string, any>;
  ipAddress?: string;
  userAgent?: string;
  request?: Request;
}

/**
 * Extracts IP address and User Agent from a Next.js Request
 */
export function extractClientMetadata(request: Request): {
  ipAddress?: string;
  userAgent?: string;
} {
  const forwardedFor = request.headers.get("x-forwarded-for");
  const realIp = request.headers.get("x-real-ip");
  const ipAddress = forwardedFor ? forwardedFor.split(",")[0].trim() : realIp || "127.0.0.1";
  const userAgent = request.headers.get("user-agent") || undefined;
  return { ipAddress, userAgent };
}

/**
 * Records an immutable security audit log event
 */
export async function logAuditEvent(params: AuditEventParams): Promise<boolean> {
  try {
    const supa = supabaseAdmin();
    const meta = params.request ? extractClientMetadata(params.request) : {};
    const payload = {
      business_id: params.businessId || null,
      actor_id: params.actorId || null,
      actor_email: params.actorEmail.toLowerCase().trim(),
      action: params.action,
      target_type: params.targetType || null,
      target_id: params.targetId || null,
      details: params.details || {},
      ip_address: params.ipAddress || meta.ipAddress || null,
      user_agent: params.userAgent || meta.userAgent || null,
    };

    const { error } = await supa.from("audit_logs").insert(payload);
    if (error) {
      console.warn("[AuditLogger] Non-fatal log insert warning:", error.message);
      return false;
    }
    return true;
  } catch (err: any) {
    console.warn("[AuditLogger] Failed to write audit event:", err?.message);
    return false;
  }
}
