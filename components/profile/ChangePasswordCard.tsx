"use client";
import { useState } from "react";
import { supabaseClient } from "@/lib/supabaseClient";
import { useProfile } from "@/lib/hooks/useProfile";
import { validatePasswordPolicy } from "@/lib/utils/passwordPolicy";
import { Lock, Eye, EyeOff, Check, AlertCircle, ShieldCheck, Loader2 } from "lucide-react";

export function ChangePasswordCard() {
  const { flags } = useProfile();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const roleType = flags?.isSuperAdmin ? "super_admin" : flags?.isAdmin ? "admin" : "staff";
  const policy = validatePasswordPolicy(newPassword, roleType);

  const strengthColorMap = {
    weak: "bg-red-500 text-red-700",
    fair: "bg-amber-500 text-amber-700",
    good: "bg-sky-500 text-sky-700",
    strong: "bg-emerald-500 text-emerald-700",
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);

    if (!currentPassword) {
      setMessage({ type: "error", text: "Please enter your current password." });
      return;
    }

    if (!newPassword) {
      setMessage({ type: "error", text: "Please enter a new password." });
      return;
    }

    if (currentPassword === newPassword) {
      setMessage({ type: "error", text: "New password must be different from your current password." });
      return;
    }

    if (newPassword !== confirmPassword) {
      setMessage({ type: "error", text: "New password and confirmation do not match." });
      return;
    }

    if (!policy.valid) {
      setMessage({ type: "error", text: policy.errors.join(" ") });
      return;
    }

    setLoading(true);
    try {
      const { data: { session } } = await supabaseClient.auth.getSession();
      if (!session?.access_token) {
        setMessage({ type: "error", text: "Session expired. Please log in again." });
        setLoading(false);
        return;
      }

      const res = await fetch("/api/user/change-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });

      const data = await res.json();
      if (!res.ok) {
        setMessage({ type: "error", text: data.error || "Failed to update password." });
      } else {
        setMessage({ type: "success", text: "Your password has been changed successfully!" });
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
      }
    } catch (err: any) {
      setMessage({ type: "error", text: err?.message || "Network error updating password." });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="p-6 border-t border-zinc-100 bg-zinc-50/50 space-y-4">
      <div className="flex items-center gap-2">
        <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center">
          <Lock size={16} />
        </div>
        <div>
          <h3 className="text-sm font-bold text-zinc-900">Security & Password</h3>
          <p className="text-xs text-zinc-500">Update your account credentials securely</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        {/* Current Password Input */}
        <div className="space-y-1">
          <label className="text-xs font-semibold text-zinc-600">Current Password</label>
          <input
            type={showPassword ? "text" : "password"}
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Enter your current password"
            className="w-full px-3 py-2 rounded-xl bg-white border border-zinc-200 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 shadow-sm"
          />
        </div>
        {/* New Password Input */}
        <div className="space-y-1">
          <label className="text-xs font-semibold text-zinc-600">New Password</label>
          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              onCopy={(e) => e.preventDefault()}
              onCut={(e) => e.preventDefault()}
              placeholder={
                roleType === "staff"
                  ? "Min 6 chars (e.g. DOB or PIN)"
                  : roleType === "super_admin"
                    ? "Min 10 chars with uppercase, lowercase, number & special char"
                    : "More than 4 chars, 1 uppercase, 1 number & 1 special char (e.g. @)"
              }
              className="w-full pr-10 pl-3 py-2 rounded-xl bg-white border border-zinc-200 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 shadow-sm"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600"
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>

          {/* Strength Bar */}
          {newPassword && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-[11px] font-semibold">
                <span className="text-zinc-500">Password Strength:</span>
                <span className="capitalize font-bold text-zinc-700">{policy.strength}</span>
              </div>
              <div className="h-1.5 w-full bg-zinc-200 rounded-full overflow-hidden flex gap-1">
                {[1, 2, 3, 4].map((step) => (
                  <div
                    key={step}
                    className={`h-full flex-1 rounded-full transition-all ${policy.score >= step
                      ? strengthColorMap[policy.strength].split(" ")[0]
                      : "bg-zinc-200"
                      }`}
                  />
                ))}
              </div>
              {roleType !== "staff" && (
                <div className="grid grid-cols-2 gap-1 pt-1 text-[11px]">
                  {[
                    {
                      ok: roleType === "super_admin" ? newPassword.trim().length >= 10 : newPassword.trim().length > 4,
                      label: roleType === "super_admin" ? "10+ characters" : "More than 4 characters",
                    },
                    { ok: /[A-Z]/.test(newPassword), label: "1 uppercase (A-Z)" },
                    { ok: /[0-9]/.test(newPassword), label: "1 number (0-9)" },
                    { ok: /[^A-Za-z0-9]/.test(newPassword.trim()), label: "1 special char (@, #, !...)" },
                  ].map((rule) => (
                    <div
                      key={rule.label}
                      className={`flex items-center gap-1 ${rule.ok ? "text-emerald-700 font-semibold" : "text-zinc-500"}`}
                    >
                      <Check size={11} className={rule.ok ? "text-emerald-600 shrink-0" : "text-zinc-300 shrink-0"} />
                      <span>{rule.label}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Confirm Password Input */}
        <div className="space-y-1">
          <label className="text-xs font-semibold text-slate-700">Confirm New Password</label>
          <input
            type={showPassword ? "text" : "password"}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            onCopy={(e) => e.preventDefault()}
            onCut={(e) => e.preventDefault()}
            onPaste={(e) => e.preventDefault()}
            onDrop={(e) => e.preventDefault()}
            placeholder="Re-enter your new password"
            className="w-full px-3 py-2 rounded-lg bg-white border border-[#E2E8F0] text-sm text-[#0F172A] placeholder-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] shadow-xs"
          />
        </div>

        {/* Status Feedback */}
        {message && (
          <div
            className={`p-3 rounded-lg text-xs font-medium flex items-center gap-2 ${message.type === "success"
              ? "bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0]"
              : "bg-slate-100 text-slate-800 border border-slate-200"
              }`}
          >
            {message.type === "success" ? (
              <ShieldCheck size={16} className="text-[#16A34A] shrink-0" />
            ) : (
              <AlertCircle size={16} className="text-slate-600 shrink-0" />
            )}
            <span>{message.text}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={loading || !newPassword || !confirmPassword}
          className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs sm:text-sm font-semibold shadow-xs transition-all disabled:opacity-50 cursor-pointer"
        >
          {loading ? (
            <>
              <Loader2 size={16} className="animate-spin" />
              <span>Updating Password...</span>
            </>
          ) : (
            <>
              <Check size={16} />
              <span>Save New Password</span>
            </>
          )}
        </button>
      </form>
    </div>
  );
}
