function escapeHtml(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function summarizeUserAgent(ua: string | null | undefined): string {
  const raw = (ua || "").trim();
  if (!raw) return "Unknown device";
  return raw.slice(0, 120);
}

export interface PasswordResetEmailParams {
  resetUrl: string;
  portalLabel: string;
  isSuperAdmin: boolean;
  ipAddress?: string | null;
  userAgent?: string | null;
  timestampIso: string;
}

export function buildPasswordResetEmail(params: PasswordResetEmailParams): {
  subject: string;
  html: string;
  text: string;
} {
  const safePortal = escapeHtml(params.portalLabel);
  const safeUrl = escapeHtml(params.resetUrl);
  const safeIp = escapeHtml(params.ipAddress || "Unavailable");
  const safeDevice = escapeHtml(summarizeUserAgent(params.userAgent));
  const safeTime = escapeHtml(params.timestampIso);

  const subject = params.isSuperAdmin
    ? "CounterCub Security: Platform Super Admin Password Reset"
    : `CounterCub Security: Password Reset for ${params.portalLabel}`;

  const mfaNoteText = params.isSuperAdmin
    ? "\nSECURITY REQUIREMENT: Because this is a Platform Super Admin account, you will also need a valid 6-digit code from your 2FA Authenticator app to complete the password reset.\n"
    : "";

  const mfaNoteHtml = params.isSuperAdmin
    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:18px 0;background-color:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;">
        <tr>
          <td style="padding:12px 16px;font-size:13px;line-height:1.6;color:#1e40af;">
            <strong>2FA Verification Required:</strong> Because this is a Platform Super Admin account, a valid 6-digit code from your enrolled Authenticator app is also required to complete this reset. An email link alone cannot change your password.
          </td>
        </tr>
      </table>`
    : "";

  const text = [
    "CounterCub Security Notice",
    "",
    `We received a request to reset the password for your ${params.portalLabel} account.`,
    mfaNoteText,
    "Use this one-time link to set a new password (expires automatically and can only be used once):",
    params.resetUrl,
    "",
    `Portal: ${params.portalLabel}`,
    `Requested at (UTC): ${params.timestampIso}`,
    `IP Address: ${params.ipAddress || "Unavailable"}`,
    `Device: ${summarizeUserAgent(params.userAgent)}`,
    "",
    "If you did not request this reset, you can safely ignore this email — your password has not changed.",
    "",
    "CounterCub Security Team",
    "support@countercub.com",
  ].join("\n");

  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
            <tr>
              <td style="background-color:#0b1f44;padding:20px 28px;">
                <span style="font-size:18px;font-weight:800;color:#ffffff;letter-spacing:-0.01em;">Counter<span style="color:#60a5fa;">Cub</span></span>
                <span style="display:inline-block;margin-left:10px;padding:3px 8px;border-radius:6px;background-color:rgba(37,99,235,0.28);color:#bfdbfe;font-size:11px;font-weight:700;vertical-align:middle;">SECURITY</span>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;font-size:14px;line-height:1.65;color:#1e293b;">
                <h1 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#0f172a;">Reset Your Password</h1>
                <p style="margin:0 0 16px;">We received a password reset request for your <strong>${safePortal}</strong> account. Click the button below to choose a new password. This link is single-use and expires automatically.</p>
                ${mfaNoteHtml}
                <table role="presentation" cellspacing="0" cellpadding="0" style="margin:22px 0;">
                  <tr>
                    <td style="border-radius:10px;background-color:#2563eb;">
                      <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 24px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px;">
                        Reset Password
                      </a>
                    </td>
                  </tr>
                </table>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:18px 0;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;">
                  <tr>
                    <td style="padding:14px 16px;font-size:12px;line-height:1.7;color:#475569;">
                      <div><strong>Portal:</strong> ${safePortal}</div>
                      <div><strong>Time (UTC):</strong> ${safeTime}</div>
                      <div><strong>IP Address:</strong> ${safeIp}</div>
                      <div><strong>Device:</strong> ${safeDevice}</div>
                    </td>
                  </tr>
                </table>
                <p style="margin:16px 0 8px;font-size:12px;color:#64748b;">If the button does not work, copy and paste this link into your browser:</p>
                <p style="margin:0 0 18px;font-size:12px;word-break:break-all;color:#2563eb;">${safeUrl}</p>
                <p style="margin:0;font-size:12px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:14px;">If you did not request a password reset, you can safely ignore this email. Your password has not been changed.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, html, text };
}

export interface PasswordChangedAlertParams {
  portalLabel: string;
  isSuperAdmin: boolean;
  ipAddress?: string | null;
  userAgent?: string | null;
  timestampIso: string;
}

export function buildPasswordChangedAlertEmail(params: PasswordChangedAlertParams): {
  subject: string;
  html: string;
  text: string;
} {
  const safePortal = escapeHtml(params.portalLabel);
  const safeIp = escapeHtml(params.ipAddress || "Unavailable");
  const safeDevice = escapeHtml(summarizeUserAgent(params.userAgent));
  const safeTime = escapeHtml(params.timestampIso);

  const subject = params.isSuperAdmin
    ? "CounterCub Security Alert: Platform Super Admin Password Changed"
    : `CounterCub Security Alert: Password Changed (${params.portalLabel})`;

  const text = [
    "CounterCub Security Alert",
    "",
    `Your password for ${params.portalLabel} was successfully updated.`,
    "For your protection, all active sessions on other devices have been signed out automatically.",
    "",
    `Portal: ${params.portalLabel}`,
    `Changed at (UTC): ${params.timestampIso}`,
    `IP Address: ${params.ipAddress || "Unavailable"}`,
    `Device: ${summarizeUserAgent(params.userAgent)}`,
    "",
    "If you did NOT make this change, contact CounterCub Security immediately at support@countercub.com.",
  ].join("\n");

  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
            <tr>
              <td style="background-color:#0b1f44;padding:20px 28px;">
                <span style="font-size:18px;font-weight:800;color:#ffffff;letter-spacing:-0.01em;">Counter<span style="color:#60a5fa;">Cub</span></span>
                <span style="display:inline-block;margin-left:10px;padding:3px 8px;border-radius:6px;background-color:rgba(22,163,74,0.28);color:#bbf7d0;font-size:11px;font-weight:700;vertical-align:middle;">PASSWORD UPDATED</span>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;font-size:14px;line-height:1.65;color:#1e293b;">
                <h1 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#0f172a;">Your Password Was Changed</h1>
                <p style="margin:0 0 16px;">The password for your <strong>${safePortal}</strong> account was just updated. All active sessions on other devices have been signed out for your protection.</p>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:18px 0;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;">
                  <tr>
                    <td style="padding:14px 16px;font-size:12px;line-height:1.7;color:#475569;">
                      <div><strong>Portal:</strong> ${safePortal}</div>
                      <div><strong>Time (UTC):</strong> ${safeTime}</div>
                      <div><strong>IP Address:</strong> ${safeIp}</div>
                      <div><strong>Device:</strong> ${safeDevice}</div>
                    </td>
                  </tr>
                </table>
                <p style="margin:0;font-size:12px;color:#b91c1c;background-color:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:12px 14px;">
                  <strong>Didn&apos;t make this change?</strong> Contact CounterCub Security immediately at <a href="mailto:support@countercub.com" style="color:#b91c1c;font-weight:700;">support@countercub.com</a>.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, html, text };
}
