"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X, Phone, Copy, Check, ExternalLink, MessageCircle } from "lucide-react";
import { openWhatsAppDeepLink } from "@/lib/whatsapp/deepLink";

export interface WhatsAppSlipModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  recipientName?: string;
  initialPhone?: string;
  initialMessage: string;
  defaultCountryCode?: string;
  reasonHint?: string;
}

/**
 * Fallback & preview modal for free 1-tap WhatsApp deep links.
 * Shown when:
 * - Store's launch_mode is "preview"
 * - Recipient store has no saved phone number
 * - Browser popup blocker prevented automatic window.open
 */
export function WhatsAppSlipModal({
  open,
  onClose,
  title = "Send on WhatsApp",
  recipientName,
  initialPhone = "",
  initialMessage,
  defaultCountryCode = "91",
  reasonHint,
}: WhatsAppSlipModalProps) {
  const [mounted, setMounted] = useState(false);
  const [phone, setPhone] = useState(initialPhone);
  const [message, setMessage] = useState(initialMessage);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (open) {
      setPhone(initialPhone);
      setMessage(initialMessage);
      setCopied(false);
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [open, initialPhone, initialMessage]);

  if (!mounted || !open) return null;

  async function handleCopy() {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(message);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      } catch {}
    }
  }

  async function handleOpenWhatsApp() {
    await openWhatsAppDeepLink({
      phone,
      message,
      defaultCountryCode,
    });
    onClose();
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wa-slip-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 bg-gradient-to-r from-emerald-50 to-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-100 border border-emerald-200 flex items-center justify-center shrink-0">
              <MessageCircle className="w-4.5 h-4.5 text-emerald-700" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 id="wa-slip-modal-title" className="text-sm font-extrabold text-slate-900 truncate">
                {title}
              </h3>
              {recipientName && (
                <p className="text-xs text-slate-500 truncate">{recipientName}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {reasonHint && (
            <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs font-medium text-amber-900">
              {reasonHint}
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Phone className="w-3.5 h-3.5" aria-hidden="true" />
              Recipient WhatsApp Number
            </label>
            <div className="flex items-center gap-2">
              <span className="h-10 px-3 rounded-xl bg-slate-100 border border-slate-200 text-slate-600 text-xs font-bold flex items-center shrink-0">
                +{defaultCountryCode}
              </span>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Enter 10-digit WhatsApp number"
                className="flex-1 h-10 px-3 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Message Preview
              </label>
              <span className="text-[10.5px] font-mono text-slate-400">
                {message.length} chars
              </span>
            </div>
            <textarea
              rows={9}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full rounded-xl border border-slate-300 p-3 text-xs leading-relaxed text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500 resize-y"
            />
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="h-9.5 px-3.5 rounded-xl text-xs font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 inline-flex items-center gap-1.5 transition cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleOpenWhatsApp()}
            className="h-9.5 px-4 rounded-xl text-xs font-extrabold bg-[#16A34A] hover:bg-[#15803D] text-white inline-flex items-center gap-1.5 shadow-xs transition cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Open WhatsApp</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
