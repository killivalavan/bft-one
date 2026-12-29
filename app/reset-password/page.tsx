"use client";

import { useEffect, useRef, useState } from "react";
import { supabaseClient } from "@/lib/supabaseClient";
import { validatePasswordPolicy, type UserRoleType } from "@/lib/utils/passwordPolicy";
import { CounterCubMark } from "@/components/ui/SeyalLogo";
import styles from "@/app/login/login.module.css";
import {
  ShieldCheck,
  Lock,
  CheckCircle,
  AlertTriangle,
  Loader2,
  ArrowLeft,
  Eye,
  EyeOff,
  Smartphone,
} from "lucide-react";

export default function ResetPasswordPage() {
  const [ready, setReady] = useState(false);
  const [hasValidToken, setHasValidToken] = useState(false);
  const [tokenUsed, setTokenUsed] = useState(false);
  const [pendingTokenHash, setPendingTokenHash] = useState<string | null>(null);
  const [recoveryAccessToken, setRecoveryAccessToken] = useState<string | null>(null);
  const [requiresMfa, setRequiresMfa] = useState(false);
  const [isSuperAdminHost, setIsSuperAdminHost] = useState(false);
  const [role, setRole] = useState<UserRoleType>("admin");

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [otpCode, setOtpCode] = useState(["", "", "", "", "", ""]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const otpInputsRef = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    let mounted = true;
    const host = typeof window !== "undefined" ? window.location.hostname.toLowerCase() : "";
    const superHost = host.startsWith("app.");
    setIsSuperAdminHost(superHost);
    if (superHost) {
      setRole("super_admin");
      setRequiresMfa(true);
    }

    const { data: sub } = supabaseClient.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if ((event === "PASSWORD_RECOVERY" || session?.user) && session?.access_token) {
        setRecoveryAccessToken(session.access_token);
        setHasValidToken(true);
        setReady(true);
      }
    });

    (async () => {
      try {
        if (typeof window !== "undefined") {
          const params = new URLSearchParams(window.location.search);
          const tokenHash = params.get("token_hash")?.trim() || "";
          const otpType = params.get("type")?.trim() || "";

          if (tokenHash && otpType === "recovery") {
            const res = await fetch(
              `/api/public/reset-password?token_hash=${encodeURIComponent(tokenHash)}&type=recovery`,
              { cache: "no-store" }
            ).catch(() => null);

            const data = res ? await res.json().catch(() => null) : null;
            if (!mounted) return;

            if (data?.requiresMfa) {
              setRequiresMfa(true);
              setRole("super_admin");
            }
            if (data?.used) {
              setTokenUsed(true);
              setHasValidToken(false);
            } else if (!data || data.valid) {
              setPendingTokenHash(tokenHash);
              setHasValidToken(true);
            } else {
              setHasValidToken(false);
            }
            setReady(true);
            return;
          }

          const code = params.get("code");
          if (code) {
            await supabaseClient.auth.exchangeCodeForSession(code).catch(() => {});
          }
        }

        const {
          data: { session },
        } = await supabaseClient.auth.getSession();
        if (!mounted) return;

        if (session?.access_token) {
          setRecoveryAccessToken(session.access_token);
          setHasValidToken(true);
          try {
            const res = await fetch("/api/user/me", {
              headers: { Authorization: `Bearer ${session.access_token}` },
              cache: "no-store",
            });
            if (res.ok && mounted) {
              const data = await res.json();
              if (data?.flags?.isSuperAdmin) {
                setRole("super_admin");
                setRequiresMfa(true);
              } else if (data?.flags?.isAdmin) {
                setRole("admin");
              } else {
                setRole("staff");
              }
            }
          } catch {}
        }
      } finally {
        if (mounted) setReady(true);
      }
    })();

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  function handleOtpChange(index: number, value: string) {
    if (value.length > 1) {
      const cleaned = value.replace(/\D/g, "").slice(0, 6);
      if (cleaned.length > 0) {
        const next = ["", "", "", "", "", ""];
        for (let i = 0; i < 6; i++) next[i] = cleaned[i] || "";
        setOtpCode(next);
        otpInputsRef.current[Math.min(cleaned.length, 5)]?.focus();
      }
      return;
    }

    const next = [...otpCode];
    next[index] = value.replace(/\D/g, "");
    setOtpCode(next);
    if (next[index] && index < 5) {
      otpInputsRef.current[index + 1]?.focus();
    }
  }

  function handleOtpKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace" && !otpCode[index] && index > 0) {
      otpInputsRef.current[index - 1]?.focus();
    }
  }

  const effectiveRole: UserRoleType = isSuperAdminHost || requiresMfa ? "super_admin" : role;
  const policyCheck = newPassword ? validatePasswordPolicy(newPassword, effectiveRole) : null;
  const totpJoined = otpCode.join("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }

    const policy = validatePasswordPolicy(newPassword, effectiveRole);
    if (!policy.valid) {
      setError(policy.errors[0] || "Password does not meet security requirements.");
      return;
    }

    if ((isSuperAdminHost || requiresMfa) && totpJoined.length !== 6) {
      setError("Please enter the 6-digit 2FA code from your Authenticator app.");
      otpInputsRef.current[0]?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/public/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tokenHash: pendingTokenHash || undefined,
          accessToken: !pendingTokenHash ? recoveryAccessToken || undefined : undefined,
          newPassword,
          totpCode: isSuperAdminHost || requiresMfa ? totpJoined : undefined,
        }),
        signal: AbortSignal.timeout(20000),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        if (data?.code === "INVALID_MFA_CODE") {
          setOtpCode(["", "", "", "", "", ""]);
          setHasValidToken(false);
          setTokenUsed(true);
        }
        setError(data?.error || "Unable to reset password. Please request a fresh link.");
        return;
      }

      // Immediately show success state, then clear any local recovery session in the background
      setDone(true);
      void supabaseClient.auth.signOut({ scope: "local" }).catch(() => {});
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update password.");
    } finally {
      setSubmitting(false);
    }
  }

  const loginHref = isSuperAdminHost || role === "super_admin" ? "/super-admin-login" : "/login";

  return (
    <div className={styles.layout}>
      <section
        className={styles.hero}
        role="img"
        aria-label="CounterCub — Smarter Business. Simpler Operations."
      />

      <main className={styles.panel}>
        <div className={styles.inner}>
          <header className={styles.brand}>
            <div className={styles.brandRow}>
              <CounterCubMark size={26} className="text-[#2563EB]" title="CounterCub" />
              <h1 className={styles.wordmark}>
                <span className={styles.wordmarkSeyal}>Counter</span>
                <span className={styles.wordmarkPro}>Cub</span>
              </h1>
            </div>
            <div className={styles.workspaceBadge}>
              <ShieldCheck size={14} className="text-[#2563EB] shrink-0" aria-hidden="true" />
              <span>
                {isSuperAdminHost ? "CounterCub Command Center" : "CounterCub Account Security"}
              </span>
            </div>
          </header>

          <div className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>Reset Password</h2>
              <p className={styles.cardSubtitle}>
                {isSuperAdminHost
                  ? "Verify your 2FA Authenticator code and set a new strong password"
                  : "Choose a strong new password for your account"}
              </p>
            </div>

            {!ready ? (
              <div className="py-8 flex flex-col items-center gap-3 text-[#64748B] text-xs font-medium">
                <Loader2 className={`${styles.spinner} text-[#2563EB]`} size={24} aria-hidden="true" />
                <span>Verifying recovery link…</span>
              </div>
            ) : done ? (
              <div className="space-y-4">
                <div
                  role="status"
                  className="p-3.5 rounded-[10px] bg-emerald-50 border border-emerald-200 text-emerald-700 text-[13px] font-medium flex items-start gap-2.5"
                >
                  <CheckCircle size={17} className="shrink-0 mt-0.5 text-emerald-600" aria-hidden="true" />
                  <span>
                    Your password has been updated and all other active sessions have been signed out. Sign in with your new password.
                  </span>
                </div>
                <a href={loginHref} className={styles.submit}>
                  <span>Continue to Sign In</span>
                </a>
              </div>
            ) : !hasValidToken ? (
              <div className="space-y-4">
                <div
                  role="alert"
                  className="p-3.5 rounded-[10px] bg-amber-50 border border-amber-200 text-amber-800 text-[13px] font-medium flex items-start gap-2.5 leading-relaxed"
                >
                  <AlertTriangle size={17} className="shrink-0 mt-0.5 text-amber-600" aria-hidden="true" />
                  <span>
                    {error ||
                      (tokenUsed
                        ? "This password reset link has already been used or invalidated for security. Please request a new reset link from the login page."
                        : "This password reset link is invalid or has expired. Please request a new reset link from the login page.")}
                  </span>
                </div>
                <a
                  href={loginHref}
                  className="w-full h-11 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#0F172A] font-semibold text-sm border border-[#E2E8F0] inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <ArrowLeft size={15} aria-hidden="true" />
                  <span>Back to Sign In</span>
                </a>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className={styles.form} aria-busy={submitting}>
                <div className={styles.field}>
                  <label htmlFor="reset-new-password" className={styles.label}>
                    New Password
                  </label>
                  <div className={styles.control}>
                    <Lock className={styles.leadingIcon} aria-hidden="true" />
                    <input
                      id="reset-new-password"
                      name="newPassword"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      onCopy={(e) => e.preventDefault()}
                      onCut={(e) => e.preventDefault()}
                      required
                      placeholder="Enter strong new password"
                      aria-invalid={error ? true : undefined}
                      className={`${styles.input} ${styles.inputWithToggle}`}
                    />
                    <button
                      type="button"
                      className={styles.toggle}
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      aria-pressed={showPassword}
                    >
                      {showPassword ? (
                        <EyeOff size={18} aria-hidden="true" />
                      ) : (
                        <Eye size={18} aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <p className="text-[11px] text-[#64748B] leading-relaxed">
                    {effectiveRole === "super_admin"
                      ? "Min 10 characters with uppercase, lowercase, number, and special character."
                      : "Must include uppercase letter, number, and special character."}
                  </p>
                  {policyCheck && (
                    <div className="flex items-center gap-2 pt-0.5">
                      <div className="flex-1 grid grid-cols-4 gap-1" aria-hidden="true">
                        {[1, 2, 3, 4].map((level) => (
                          <span
                            key={level}
                            className={`h-1 rounded-full transition-colors ${
                              policyCheck.score >= level
                                ? policyCheck.strength === "strong"
                                  ? "bg-emerald-500"
                                  : policyCheck.strength === "good"
                                    ? "bg-[#2563EB]"
                                    : policyCheck.strength === "fair"
                                      ? "bg-amber-500"
                                      : "bg-rose-500"
                                : "bg-[#E2E8F0]"
                            }`}
                          />
                        ))}
                      </div>
                      <span className="text-[11px] font-semibold capitalize text-[#64748B]">
                        {policyCheck.strength}
                      </span>
                    </div>
                  )}
                </div>

                <div className={styles.field}>
                  <label htmlFor="reset-confirm-password" className={styles.label}>
                    Confirm New Password
                  </label>
                  <div className={styles.control}>
                    <Lock className={styles.leadingIcon} aria-hidden="true" />
                    <input
                      id="reset-confirm-password"
                      name="confirmPassword"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      onCopy={(e) => e.preventDefault()}
                      onCut={(e) => e.preventDefault()}
                      onPaste={(e) => e.preventDefault()}
                      onDrop={(e) => e.preventDefault()}
                      required
                      placeholder="Re-enter new password"
                      aria-invalid={error ? true : undefined}
                      className={styles.input}
                    />
                  </div>
                </div>

                {(isSuperAdminHost || requiresMfa) && (
                  <div className="p-3.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-2.5">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#1E40AF]">
                      <Smartphone size={14} className="shrink-0" aria-hidden="true" />
                      <span>2FA Authenticator Code (Required)</span>
                    </div>
                    <p className="text-[11px] text-[#64748B] leading-relaxed">
                      For zero-trust protection, an email link alone cannot change a Super Admin password. Enter the 6-digit code from your Authenticator app.
                    </p>
                    <div className="flex items-center justify-center gap-2">
                      {otpCode.map((digit, idx) => (
                        <input
                          key={idx}
                          ref={(el) => {
                            otpInputsRef.current[idx] = el;
                          }}
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          autoComplete={idx === 0 ? "one-time-code" : "off"}
                          maxLength={6}
                          value={digit}
                          aria-label={`2FA digit ${idx + 1} of 6`}
                          onChange={(e) => handleOtpChange(idx, e.target.value)}
                          onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                          className="flex-1 min-w-0 max-w-11 h-11 text-center text-lg font-bold font-mono bg-white border border-[#E2E8F0] rounded-lg text-[#0F172A] hover:border-[#CBD5E1] focus:outline-none focus:border-[#2563EB] focus:ring-[3px] focus:ring-[#2563EB]/18 transition-all"
                        />
                      ))}
                    </div>
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className={`${styles.error} flex items-start gap-2`}
                  >
                    <AlertTriangle size={16} className="shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className={styles.submit}
                >
                  {submitting ? (
                    <>
                      <Loader2 size={18} className={styles.spinner} aria-hidden="true" />
                      <span>Updating password…</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck size={18} aria-hidden="true" />
                      <span>Save New Password</span>
                    </>
                  )}
                </button>
              </form>
            )}
          </div>

          <footer className={styles.footer}>
            <p>&copy; {new Date().getFullYear()} CounterCub. All rights reserved.</p>
            <a href={loginHref} className={`${styles.rootLink} inline-flex items-center gap-1`}>
              <ArrowLeft size={12} aria-hidden="true" />
              <span>Back to Sign In</span>
            </a>
          </footer>
        </div>
      </main>
    </div>
  );
}
