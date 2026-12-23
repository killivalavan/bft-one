"use client";

import { useState, useEffect, useRef } from "react";
import { supabaseClient } from "@/lib/supabaseClient";
import { resetProfileCache, setVerifiedProfileCache } from "@/lib/hooks/useProfile";
import {
  ShieldCheck,
  Mail,
  Lock,
  Eye,
  EyeOff,
  Loader2,
  CheckCircle,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
  Copy,
  Check,
  Smartphone,
} from "lucide-react";
import { getMarketingUrl } from "@/lib/tenant/hostUrls";
import { CounterCubMark } from "@/components/ui/SeyalLogo";
import styles from "@/app/login/login.module.css";

type AuthStep = "credentials" | "mfa_challenge" | "mfa_enroll";

function withTimeout<T>(promise: PromiseLike<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    Promise.resolve(promise).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export default function SuperAdminLoginPage() {
  const [step, setStep] = useState<AuthStep>("credentials");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [otpCode, setOtpCode] = useState(["", "", "", "", "", ""]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [copiedKey, setCopiedKey] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [shopSelectorUrl, setShopSelectorUrl] = useState(
    "https://www.countercub.com/#workspace"
  );

  // MFA State
  const [factorId, setFactorId] = useState<string>("");
  const [verifiedFactorIds, setVerifiedFactorIds] = useState<string[]>([]);
  const [qrCodeUrl, setQrCodeUrl] = useState<string>("");
  const [secretKey, setSecretKey] = useState<string>("");

  const otpInputsRef = useRef<(HTMLInputElement | null)[]>([]);

  // Check existing session on mount: auto-redirect if already Super Admin with valid session
  useEffect(() => {
    setShopSelectorUrl(getMarketingUrl("/#workspace"));
    let isMounted = true;
    (async () => {
      try {
        if (typeof window !== "undefined") {
          const params = new URLSearchParams(window.location.search);
          if (params.get("error") === "not_super_admin") {
            setError(
              "Access Denied: This account is not a CounterCub Platform Super Administrator."
            );
            // Strip ?error=not_super_admin from the address bar so refreshing doesn't re-trigger it
            window.history.replaceState({}, "", window.location.pathname);
            resetProfileCache();
            await supabaseClient.auth.signOut().catch(() => {});
            return;
          }
        }

        const {
          data: { session },
        } = await supabaseClient.auth.getSession();
        if (!session?.user || !isMounted) return;

        const token = session?.access_token;
        let isSuper = false;

        try {
          const res = await fetch("/api/user/me", {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            cache: "no-store",
          });
          if (res.ok) {
            const data = await res.json();
            isSuper = Boolean(data?.flags?.isSuperAdmin);
          }
        } catch {}

        if (!isSuper) {
          const { data: prof } = await supabaseClient
            .from("profiles")
            .select("is_super_admin")
            .eq("id", session.user.id)
            .maybeSingle();
          isSuper = Boolean(prof?.is_super_admin);
        }

        if (!isSuper) return;

        // Check MFA assurance level
        const aalRes = await supabaseClient.auth.mfa.getAuthenticatorAssuranceLevel();
        const currentAal = aalRes.data?.currentLevel;

        const { data: factorsData } = await supabaseClient.auth.mfa.listFactors();
        const totpFactors = factorsData?.totp || [];
        const verifiedFactor = totpFactors.find((f) => f.status === "verified");

        if (!verifiedFactor) {
          // Mandatory 2FA: clean up any abandoned unverified factors and start TOTP enrollment
          // Note: listFactors().totp only contains verified factors; use .all to find abandoned ones
          for (const f of factorsData?.all || []) {
            if (f.factor_type === "totp" && f.status !== "verified") {
              await supabaseClient.auth.mfa.unenroll({ factorId: f.id }).catch(() => {});
            }
          }
          const { data: enrollData, error: enrollErr } = await supabaseClient.auth.mfa.enroll({
            factorType: "totp",
            friendlyName: "CounterCub Command Authenticator",
          });
          if (!enrollErr && enrollData && isMounted) {
            setFactorId(enrollData.id);
            setQrCodeUrl(enrollData.totp?.qr_code || "");
            setSecretKey(enrollData.totp?.secret || "");
            setStep("mfa_enroll");
          }
          return;
        }

        if (currentAal === "aal2") {
          // Already logged in with full 2FA: go straight to dashboard
          window.location.href = "/";
          return;
        }

        // Has verified factor(s) but at aal1: jump straight to TOTP challenge (support all enrolled devices)
        const allVerifiedIds = totpFactors
          .filter((f) => f.status === "verified")
          .map((f) => f.id);
        setFactorId(verifiedFactor.id);
        setVerifiedFactorIds(allVerifiedIds);
        setStep("mfa_challenge");
      } catch (e) {
        console.warn("Session check error on super-admin-login:", e);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, []);

  async function handleSendResetEmail(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes("@")) {
      setError("Please enter your Master Admin email address.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/public/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmed }),
        signal: AbortSignal.timeout(12000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Failed to send reset link.");
        return;
      }
      setResetSent(true);
    } catch (err: any) {
      setError(err?.message || "Failed to send reset link.");
    } finally {
      setLoading(false);
    }
  }

  // Handle standard Email + Password submission
  async function handleCredentialsLogin(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setLoading(true);
    setStatusMessage("Signing in…");

    try {
      const normalizedEmail = email.toLowerCase().trim();

      // 1. Authenticate with Supabase (with timeout so UI never hangs indefinitely)
      const { data: authData, error: authErr } = await withTimeout(
        supabaseClient.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        }),
        12000,
        "Sign-in timed out. Please check your internet connection or try again."
      );

      if (authErr || !authData?.user) {
        throw new Error(authErr?.message || "Invalid credentials. Please verify your email and password.");
      }

      // 2. Strict Super Admin Role Verification: Authoritative Database Flag Only
      setStatusMessage("Checking permissions…");
      const token = authData.session?.access_token;
      let isSuper = false;
      let meApiChecked = false;
      let meApiError: string | null = null;

      try {
        const res = await fetch("/api/user/me", {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: "no-store",
          signal: AbortSignal.timeout(12000),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          meApiChecked = true;
          isSuper = Boolean(data?.flags?.isSuperAdmin);
        } else {
          meApiError = data?.error || `Permission API returned HTTP ${res.status}.`;
        }
      } catch (apiErr: any) {
        meApiError = apiErr?.message || "Permission API request failed.";
      }

      if (!meApiChecked) {
        const { data: profile, error: profErr } = await withTimeout(
          supabaseClient
            .from("profiles")
            .select("is_super_admin")
            .eq("id", authData.user.id)
            .maybeSingle(),
          12000,
          meApiError
            ? `Permission check timed out (${meApiError})`
            : "Permission check timed out. Please try again."
        );
        if (profErr) {
          throw new Error(profErr.message || meApiError || "Unable to verify account permissions.");
        }
        isSuper = Boolean(profile?.is_super_admin);
      }

      if (!isSuper) {
        // Block client admins & staff from using this portal (non-blocking local sign-out)
        void supabaseClient.auth.signOut({ scope: "local" }).catch(() => {});
        throw new Error(
          "Access Denied: This portal is exclusively reserved for CounterCub Platform Owners. Store accounts must use the shop login."
        );
      }

      // Persist verified Super Admin profile cache & email identifier for active session
      setVerifiedProfileCache(authData.user.id, {
        isAdmin: true,
        isStockManager: false,
        isSuperAdmin: true,
        businessId: null,
      });
      try {
        localStorage.setItem("bftone_display_email", normalizedEmail);
      } catch {}

      // 3. Check 2FA (MFA) Enrollment
      setStatusMessage("Loading 2FA…");
      const { data: factorsData, error: factorsErr } = await withTimeout(
        supabaseClient.auth.mfa.listFactors(),
        10000,
        "2FA status check timed out. Please refresh and try again."
      );

      if (factorsErr) {
        console.warn("Could not list MFA factors:", factorsErr);
      }

      const totpFactors = factorsData?.totp || [];
      const verifiedFactor = totpFactors.find((f) => f.status === "verified");

      if (verifiedFactor) {
        // 2FA is already enrolled -> Prompt for 6-digit TOTP challenge (support all enrolled devices)
        const allVerifiedIds = totpFactors
          .filter((f) => f.status === "verified")
          .map((f) => f.id);
        setFactorId(verifiedFactor.id);
        setVerifiedFactorIds(allVerifiedIds);
        setStep("mfa_challenge");
      } else {
        // First time 2FA setup -> Clean up any stale unverified factors, then enroll new TOTP factor & present QR Code
        // Note: listFactors().totp only contains verified factors; use .all to find abandoned ones
        for (const f of factorsData?.all || []) {
          if (f.factor_type === "totp" && f.status !== "verified") {
            await withTimeout(
              supabaseClient.auth.mfa.unenroll({ factorId: f.id }),
              6000,
              "Could not clear old 2FA setup."
            ).catch(() => {});
          }
        }
        const { data: enrollData, error: enrollErr } = await withTimeout(
          supabaseClient.auth.mfa.enroll({
            factorType: "totp",
            friendlyName: "CounterCub Command Authenticator",
          }),
          10000,
          "2FA setup timed out. Please try again."
        );

        if (enrollErr || !enrollData) {
          throw new Error(enrollErr?.message || "Failed to initialize 2-Factor Authentication enrollment.");
        }

        setFactorId(enrollData.id);
        setQrCodeUrl(enrollData.totp?.qr_code || "");
        setSecretKey(enrollData.totp?.secret || "");
        setStep("mfa_enroll");
      }
    } catch (err: any) {
      setError(err?.message || "Authentication failed.");
    } finally {
      setLoading(false);
      setStatusMessage("");
    }
  }

  // Handle OTP digit changes with auto-focus next
  function handleOtpChange(index: number, value: string) {
    if (value.length > 1) {
      // Handle pasting whole 6-digit code
      const cleaned = value.replace(/\D/g, "").slice(0, 6);
      if (cleaned.length > 0) {
        const newOtp = [...otpCode];
        for (let i = 0; i < 6; i++) {
          newOtp[i] = cleaned[i] || "";
        }
        setOtpCode(newOtp);
        const focusIdx = Math.min(cleaned.length, 5);
        otpInputsRef.current[focusIdx]?.focus();
        if (cleaned.length === 6) {
          submitOtp(newOtp.join(""));
        }
      }
      return;
    }

    const newOtp = [...otpCode];
    newOtp[index] = value.replace(/\D/g, "");
    setOtpCode(newOtp);

    // Advance focus
    if (value && index < 5) {
      otpInputsRef.current[index + 1]?.focus();
    }

    // Auto submit when complete
    const fullCode = newOtp.join("");
    if (fullCode.length === 6 && !newOtp.includes("")) {
      submitOtp(fullCode);
    }
  }

  function handleOtpKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace" && !otpCode[index] && index > 0) {
      otpInputsRef.current[index - 1]?.focus();
    }
  }

  // Verify the 6-digit TOTP code
  async function submitOtp(codeToVerify?: string) {
    const code = codeToVerify || otpCode.join("");
    if (code.length !== 6) {
      setError("Please enter all 6 digits from your Authenticator app.");
      return;
    }

    setError(null);
    setLoading(true);

    try {
      if (step === "mfa_challenge") {
        // Try all verified enrolled TOTP devices (e.g., primary + backup authenticator)
        const candidates =
          verifiedFactorIds.length > 0 ? verifiedFactorIds : factorId ? [factorId] : [];
        let verified = false;
        let lastErr: Error | null = null;

        for (const candidateFactorId of candidates) {
          const { error: challengeErr } = await withTimeout(
            supabaseClient.auth.mfa.challengeAndVerify({
              factorId: candidateFactorId,
              code,
            }),
            12000,
            "2FA verification timed out. Please try again."
          );
          if (!challengeErr) {
            verified = true;
            break;
          }
          lastErr = challengeErr;
        }

        if (!verified) {
          throw new Error(
            lastErr?.message?.toLowerCase().includes("timed out")
              ? lastErr.message
              : "Invalid 2FA code. Please check your Authenticator app and try again."
          );
        }
      } else if (step === "mfa_enroll") {
        // First-time enrollment verification
        const { data: challenge, error: challengeErr } = await withTimeout(
          supabaseClient.auth.mfa.challenge({
            factorId,
          }),
          10000,
          "2FA challenge timed out. Please try again."
        );

        if (challengeErr) throw new Error(challengeErr.message);

        const { error: verifyErr } = await withTimeout(
          supabaseClient.auth.mfa.verify({
            factorId,
            challengeId: challenge.id,
            code,
          }),
          10000,
          "2FA confirmation timed out. Please try again."
        );

        if (verifyErr) {
          throw new Error("Invalid verification code. Please confirm the secret key in your app.");
        }
      }

      // Ensure session is refreshed with the AAL2 access token (bounded so redirect never hangs)
      await withTimeout(
        supabaseClient.auth.refreshSession(),
        5000,
        "Session refresh timed out."
      ).catch(() => {});

      // Success: Redirect to Super Admin Hub at root /
      window.location.href = "/";
    } catch (err: any) {
      setError(err?.message || "2FA verification failed.");
      setLoading(false);
    }
  }

  // Auto-focus first OTP input when entering 2FA step
  useEffect(() => {
    if (step === "mfa_challenge" || step === "mfa_enroll") {
      const t = setTimeout(() => otpInputsRef.current[0]?.focus(), 80);
      return () => clearTimeout(t);
    }
  }, [step]);

  function copySecret() {
    if (typeof navigator !== "undefined" && navigator.clipboard && secretKey) {
      navigator.clipboard.writeText(secretKey);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    }
  }

  const isMfaStep = step === "mfa_challenge" || step === "mfa_enroll";
  const otpComplete = otpCode.join("").length === 6 && !otpCode.includes("");

  const cardTitle = forgotMode
    ? "Reset Password"
    : step === "credentials"
      ? "Platform Sign In"
      : step === "mfa_challenge"
        ? "Two-Factor Verification"
        : "Activate Two-Factor Auth";

  const cardSubtitle = forgotMode
    ? "Enter your admin email to receive a reset link"
    : step === "credentials"
      ? "Authorized Super Admin access with 2FA"
      : step === "mfa_challenge"
        ? "Enter the 6-digit code from your Authenticator app"
        : "Scan the QR code below with your Authenticator app";

  return (
    <div className={styles.layout}>
      <section
        className={styles.hero}
        role="img"
        aria-label="CounterCub — Smarter Business. Simpler Operations. Manage your shop, team, sales and inventory in one place."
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
              <span>CounterCub Command Center</span>
            </div>
          </header>

          <div className={styles.card}>
            {/* Step Progress Indicator */}
            {!forgotMode && (
              <div className="mb-5 space-y-2" aria-label={`Step ${isMfaStep ? 2 : 1} of 2`}>
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B]">
                  <span className="inline-flex items-center gap-1.5 text-[#1E40AF]">
                    <Lock size={12} aria-hidden="true" />
                    {isMfaStep ? "2FA Security Check" : "Identity Verification"}
                  </span>
                  <span className="font-mono text-[#64748B] tabular-nums">
                    {isMfaStep ? "2 / 2" : "1 / 2"}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5" aria-hidden="true">
                  <span className="h-1 rounded-full bg-[#2563EB]" />
                  <span
                    className={`h-1 rounded-full transition-colors duration-300 ${
                      isMfaStep ? "bg-[#2563EB]" : "bg-[#E2E8F0]"
                    }`}
                  />
                </div>
              </div>
            )}

            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>{cardTitle}</h2>
              <p className={styles.cardSubtitle}>{cardSubtitle}</p>
            </div>

            {/* STEP 1A: FORGOT PASSWORD */}
            {step === "credentials" && forgotMode && (
              <form onSubmit={handleSendResetEmail} className={styles.form} aria-busy={loading}>
                <div className={styles.field}>
                  <label htmlFor="sa-reset-email" className={styles.label}>
                    Admin Email
                  </label>
                  <div className={styles.control}>
                    <Mail className={styles.leadingIcon} aria-hidden="true" />
                    <input
                      id="sa-reset-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      spellCheck={false}
                      required
                      placeholder="support@countercub.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      aria-invalid={error ? true : undefined}
                      aria-describedby={error ? "sa-login-error" : undefined}
                      className={styles.input}
                    />
                  </div>
                </div>

                {resetSent && (
                  <div
                    role="status"
                    className="p-3 rounded-[10px] bg-emerald-50 border border-emerald-200 text-emerald-700 text-[13px] font-medium flex items-start gap-2"
                  >
                    <CheckCircle size={16} className="text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>If an account exists for {email.trim()}, a password reset link has been sent.</span>
                  </div>
                )}

                {error && (
                  <div
                    id="sa-login-error"
                    role="alert"
                    className={`${styles.error} flex items-start gap-2`}
                  >
                    <AlertTriangle size={16} className="shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                )}

                <button type="submit" className={styles.submit} disabled={loading}>
                  {loading ? (
                    <>
                      <Loader2 size={18} className={styles.spinner} aria-hidden="true" />
                      <span>Sending…</span>
                    </>
                  ) : (
                    <span>Send Reset Link</span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setForgotMode(false);
                    setResetSent(false);
                    setError(null);
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-[#64748B] hover:text-[#0F172A] py-1.5 transition-colors cursor-pointer"
                >
                  <ArrowLeft size={13} aria-hidden="true" />
                  <span>Back to Sign In</span>
                </button>
              </form>
            )}

            {/* STEP 1B: CREDENTIALS */}
            {step === "credentials" && !forgotMode && (
              <form onSubmit={handleCredentialsLogin} className={styles.form} aria-busy={loading}>
                <div className={styles.field}>
                  <label htmlFor="sa-login-email" className={styles.label}>
                    Admin Email
                  </label>
                  <div className={styles.control}>
                    <Mail className={styles.leadingIcon} aria-hidden="true" />
                    <input
                      id="sa-login-email"
                      name="email"
                      type="email"
                      inputMode="email"
                      autoComplete="username"
                      autoCapitalize="none"
                      spellCheck={false}
                      required
                      placeholder="support@countercub.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      aria-invalid={error ? true : undefined}
                      aria-describedby={error ? "sa-login-error" : undefined}
                      className={styles.input}
                    />
                  </div>
                </div>

                <div className={styles.field}>
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="sa-login-password" className={styles.label}>
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setForgotMode(true);
                        setResetSent(false);
                        setError(null);
                      }}
                      className="text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] py-1.5 -my-1.5 px-1 shrink-0 cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className={styles.control}>
                    <Lock className={styles.leadingIcon} aria-hidden="true" />
                    <input
                      id="sa-login-password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      required
                      placeholder="••••••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      aria-invalid={error ? true : undefined}
                      aria-describedby={error ? "sa-login-error" : undefined}
                      className={`${styles.input} ${styles.inputWithToggle}`}
                    />
                    <button
                      type="button"
                      id="sa-login-toggle-password"
                      className={styles.toggle}
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      aria-pressed={showPassword}
                      aria-controls="sa-login-password"
                    >
                      {showPassword ? (
                        <EyeOff size={18} aria-hidden="true" />
                      ) : (
                        <Eye size={18} aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {error && (
                  <div
                    id="sa-login-error"
                    role="alert"
                    className={`${styles.error} flex items-start gap-2`}
                  >
                    <AlertTriangle size={16} className="shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="submit"
                  id="sa-login-submit"
                  className={styles.submit}
                  disabled={loading}
                >
                  {loading ? (
                    <>
                      <Loader2 size={18} className={styles.spinner} aria-hidden="true" />
                      <span>{statusMessage || "Verifying…"}</span>
                    </>
                  ) : (
                    <>
                      <span>Continue to 2FA</span>
                      <ArrowRight size={17} aria-hidden="true" />
                    </>
                  )}
                </button>
              </form>
            )}

            {/* STEP 2A: 2FA TOTP CHALLENGE */}
            {step === "mfa_challenge" && (
              <div className={styles.form} aria-busy={loading}>
                <div className="flex justify-center pb-1">
                  <div className="w-12 h-12 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#2563EB] flex items-center justify-center">
                    <Smartphone size={22} aria-hidden="true" />
                  </div>
                </div>

                <div className={styles.field}>
                  <label className={`${styles.label} text-center`}>
                    6-Digit Authenticator Code
                  </label>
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
                        aria-label={`Verification code digit ${idx + 1} of 6`}
                        aria-invalid={error ? true : undefined}
                        onChange={(e) => handleOtpChange(idx, e.target.value)}
                        onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                        className="flex-1 min-w-0 max-w-12 h-12 sm:h-[52px] text-center text-xl font-bold font-mono bg-white border border-[#E2E8F0] rounded-lg text-[#0F172A] hover:border-[#CBD5E1] focus:outline-none focus:border-[#2563EB] focus:ring-[3px] focus:ring-[#2563EB]/18 transition-all"
                      />
                    ))}
                  </div>
                </div>

                {error && (
                  <div
                    id="sa-login-error"
                    role="alert"
                    className={`${styles.error} flex items-start gap-2`}
                  >
                    <AlertTriangle size={16} className="shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => submitOtp()}
                  disabled={loading || !otpComplete}
                  className={styles.submit}
                >
                  {loading ? (
                    <>
                      <Loader2 size={18} className={styles.spinner} aria-hidden="true" />
                      <span>Verifying code…</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck size={18} aria-hidden="true" />
                      <span>Verify &amp; Enter Portal</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setStep("credentials");
                    setOtpCode(["", "", "", "", "", ""]);
                    setError(null);
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-[#64748B] hover:text-[#0F172A] py-1.5 transition-colors cursor-pointer"
                >
                  <ArrowLeft size={13} aria-hidden="true" />
                  <span>Back to Credentials</span>
                </button>
              </div>
            )}

            {/* STEP 2B: FIRST TIME 2FA ENROLLMENT */}
            {step === "mfa_enroll" && (
              <div className={styles.form} aria-busy={loading}>
                <div className="p-4 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-center space-y-3">
                  <p className="text-[11px] font-bold text-[#1E40AF] uppercase tracking-wider">
                    First-Time 2FA Setup
                  </p>

                  {qrCodeUrl ? (
                    <div className="inline-flex p-2.5 rounded-md bg-white border border-[#E2E8F0] shadow-xs">
                      <img src={qrCodeUrl} alt="2FA QR Code" className="w-40 h-40" />
                    </div>
                  ) : (
                    <div className="w-40 h-40 mx-auto rounded-md bg-white border border-[#E2E8F0] flex items-center justify-center text-[#94A3B8]">
                      <Loader2 className={styles.spinner} size={22} aria-hidden="true" />
                    </div>
                  )}

                  {secretKey && (
                    <div className="space-y-1">
                      <p className="text-[11px] text-[#64748B]">
                        Can&apos;t scan? Enter setup key manually:
                      </p>
                      <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-white border border-[#E2E8F0] text-xs font-mono text-[#0F172A] max-w-full">
                        <span className="truncate">{secretKey}</span>
                        <button
                          type="button"
                          onClick={copySecret}
                          className="text-[#64748B] hover:text-[#2563EB] transition-colors p-0.5 shrink-0 cursor-pointer"
                          title="Copy Setup Key"
                          aria-label="Copy setup key"
                        >
                          {copiedKey ? (
                            <Check size={14} className="text-emerald-600" aria-hidden="true" />
                          ) : (
                            <Copy size={14} aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className={styles.field}>
                  <label className={`${styles.label} text-center`}>
                    Enter the 6-digit code to confirm
                  </label>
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
                        aria-label={`Confirmation code digit ${idx + 1} of 6`}
                        aria-invalid={error ? true : undefined}
                        onChange={(e) => handleOtpChange(idx, e.target.value)}
                        onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                        className="flex-1 min-w-0 max-w-12 h-12 text-center text-xl font-bold font-mono bg-white border border-[#E2E8F0] rounded-lg text-[#0F172A] hover:border-[#CBD5E1] focus:outline-none focus:border-[#2563EB] focus:ring-[3px] focus:ring-[#2563EB]/18 transition-all"
                      />
                    ))}
                  </div>
                </div>

                {error && (
                  <div
                    id="sa-login-error"
                    role="alert"
                    className={`${styles.error} flex items-start gap-2`}
                  >
                    <AlertTriangle size={16} className="shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => submitOtp()}
                  disabled={loading || !otpComplete}
                  className={styles.submit}
                >
                  {loading ? (
                    <>
                      <Loader2 size={18} className={styles.spinner} aria-hidden="true" />
                      <span>Activating 2FA…</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck size={18} aria-hidden="true" />
                      <span>Activate 2FA &amp; Enter Portal</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          <footer className={styles.footer}>
            <p>&copy; {new Date().getFullYear()} CounterCub. All rights reserved.</p>
            <a href={shopSelectorUrl} className={`${styles.rootLink} inline-flex items-center gap-1`}>
              <ArrowLeft size={12} aria-hidden="true" />
              <span>Store Login</span>
            </a>
          </footer>
        </div>
      </main>
    </div>
  );
}
