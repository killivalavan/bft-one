"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Info,
  Sparkles,
  X,
} from "lucide-react";
import { twMerge } from "tailwind-merge";

export type ToastVariant = "success" | "error" | "info" | "warning";

export type Toast = {
  id: string;
  title: string;
  description?: string;
  variant?: ToastVariant;
  duration?: number;
  action?: {
    label: string;
    onClick: () => void;
  };
};

export type ToastCtx = {
  toast: (t: Omit<Toast, "id">) => void;
  dismiss: (id?: string) => void;
};

const Ctx = createContext<ToastCtx | null>(null);

const VARIANT_CONFIG: Record<
  ToastVariant | "default",
  {
    icon: React.ComponentType<{ className?: string }>;
    iconBg: string;
    iconColor: string;
    borderColor: string;
    glowColor: string;
    progressColor: string;
  }
> = {
  success: {
    icon: CheckCircle2,
    iconBg: "bg-emerald-50 border-emerald-200/80",
    iconColor: "text-emerald-600",
    borderColor: "border-emerald-200/80",
    glowColor: "shadow-[0_12px_32px_-8px_rgba(15,23,42,0.14),0_2px_6px_-1px_rgba(16,185,129,0.12)]",
    progressColor: "bg-emerald-500",
  },
  error: {
    icon: AlertCircle,
    iconBg: "bg-rose-50 border-rose-200/80",
    iconColor: "text-rose-600",
    borderColor: "border-rose-200/80",
    glowColor: "shadow-[0_12px_32px_-8px_rgba(15,23,42,0.14),0_2px_6px_-1px_rgba(244,63,94,0.14)]",
    progressColor: "bg-rose-500",
  },
  warning: {
    icon: AlertTriangle,
    iconBg: "bg-amber-50 border-amber-200/80",
    iconColor: "text-amber-600",
    borderColor: "border-amber-200/80",
    glowColor: "shadow-[0_12px_32px_-8px_rgba(15,23,42,0.14),0_2px_6px_-1px_rgba(245,158,11,0.14)]",
    progressColor: "bg-amber-500",
  },
  info: {
    icon: Info,
    iconBg: "bg-blue-50 border-blue-200/80",
    iconColor: "text-blue-600",
    borderColor: "border-blue-200/80",
    glowColor: "shadow-[0_12px_32px_-8px_rgba(15,23,42,0.14),0_2px_6px_-1px_rgba(37,99,235,0.12)]",
    progressColor: "bg-blue-500",
  },
  default: {
    icon: Sparkles,
    iconBg: "bg-slate-100 border-slate-200",
    iconColor: "text-slate-600",
    borderColor: "border-slate-200",
    glowColor: "shadow-[0_12px_32px_-8px_rgba(15,23,42,0.14)]",
    progressColor: "bg-slate-500",
  },
};

function ToastItem({
  toast,
  onDismiss,
}: {
  toast: Toast;
  onDismiss: (id: string) => void;
}) {
  const [isExiting, setIsExiting] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const duration = toast.duration ?? (toast.variant === "error" ? 4500 : 3500);

  const startTimeRef = useRef<number>(Date.now());
  const remainingTimeRef = useRef<number>(duration);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // Touch gesture state for swipe-to-dismiss
  const touchStartY = useRef<number | null>(null);
  const touchStartX = useRef<number | null>(null);

  const triggerDismiss = useCallback(() => {
    if (isExiting) return;
    setIsExiting(true);
    setTimeout(() => {
      onDismiss(toast.id);
    }, 220);
  }, [isExiting, onDismiss, toast.id]);

  useEffect(() => {
    if (isPaused) {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      remainingTimeRef.current -= Date.now() - startTimeRef.current;
    } else {
      startTimeRef.current = Date.now();
      const timeToWait = Math.max(remainingTimeRef.current, 0);
      timerRef.current = setTimeout(() => {
        triggerDismiss();
      }, timeToWait);
    }

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, [isPaused, triggerDismiss]);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartY.current = e.touches[0].clientY;
    touchStartX.current = e.touches[0].clientX;
    setIsPaused(true);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartY.current !== null && touchStartX.current !== null) {
      const deltaY = e.changedTouches[0].clientY - touchStartY.current;
      const deltaX = e.changedTouches[0].clientX - touchStartX.current;
      // On mobile (top positioned), swipe UP (deltaY < -30) or swipe horizontal (abs(deltaX) > 60) dismisses
      if (deltaY < -30 || Math.abs(deltaX) > 60) {
        triggerDismiss();
        return;
      }
    }
    touchStartY.current = null;
    touchStartX.current = null;
    setIsPaused(false);
  };

  const config = VARIANT_CONFIG[toast.variant || "default"];
  const Icon = config.icon;

  return (
    <div
      role={toast.variant === "error" ? "alert" : "status"}
      aria-live="polite"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className={twMerge(
        "pointer-events-auto relative w-full sm:w-auto sm:min-w-[260px] sm:max-w-[360px] overflow-hidden select-none",
        "rounded-2xl bg-white/95 backdrop-blur-xl",
        "text-[#0F172A] border",
        config.borderColor,
        config.glowColor,
        "transition-all duration-200 ease-out",
        isExiting
          ? "opacity-0 scale-95 -translate-y-2 sm:translate-y-2 pointer-events-none"
          : "opacity-100 scale-100 translate-y-0 animate-in fade-in zoom-in-95 slide-in-from-top-2 sm:slide-in-from-bottom-2 duration-200"
      )}
    >
      <div className="flex items-center gap-2.5 px-3 py-2.5 sm:px-3.5 sm:py-2.5">
        {/* Crisp Semantic Icon Pill */}
        <div
          className={twMerge(
            "shrink-0 flex items-center justify-center w-7 h-7 rounded-xl border",
            config.iconBg,
            config.iconColor
          )}
        >
          <Icon className="w-3.5 h-3.5" />
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0 pr-0.5">
          <div className="text-xs font-bold tracking-tight text-[#0F172A] leading-snug break-words">
            {toast.title}
          </div>
          {toast.description && (
            <div className="text-[11px] font-medium text-slate-500 leading-snug mt-0.5 break-words line-clamp-2">
              {toast.description}
            </div>
          )}

          {/* Action button if provided */}
          {toast.action && (
            <div className="mt-1.5">
              <button
                type="button"
                onClick={() => {
                  toast.action?.onClick();
                  triggerDismiss();
                }}
                className="inline-flex items-center text-[10.5px] font-bold px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#0F172A] border border-slate-200 transition-colors cursor-pointer"
              >
                {toast.action.label}
              </button>
            </div>
          )}
        </div>

        {/* Close Button */}
        <button
          type="button"
          onClick={triggerDismiss}
          aria-label="Dismiss notification"
          className="shrink-0 p-1 -mr-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Hairline progress countdown bar */}
      <div className="h-[2px] w-full bg-slate-100 overflow-hidden">
        <div
          className={twMerge("h-full transition-colors opacity-80", config.progressColor)}
          style={{
            animation: `toast-progress ${duration}ms linear forwards`,
            animationPlayState: isPaused ? "paused" : "running",
          }}
        />
      </div>
    </div>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const dismiss = useCallback((id?: string) => {
    if (id) {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    } else {
      setToasts([]);
    }
  }, []);

  const toast = useCallback((t: Omit<Toast, "id">) => {
    const id = Math.random().toString(36).slice(2, 9);
    // Keep up to 3 active toasts (newest at front/end)
    setToasts((prev) => {
      const filtered = prev.slice(-2);
      return [...filtered, { id, ...t }];
    });
  }, []);

  return (
    <Ctx.Provider value={{ toast, dismiss }}>
      {children}

      {/* 
        Responsive Toaster Container:
        - Mobile: Top-center compact pill with safe-area inset (clears bottom tab bar).
        - Desktop: Bottom-center floating pill (clears both top header badges and bottom-right POS CTAs).
      */}
      <div
        aria-live="polite"
        role="region"
        className={twMerge(
          "pointer-events-none fixed z-[120] flex flex-col gap-2 items-center",
          "top-[max(0.5rem,env(safe-area-inset-top,0.5rem))] left-3 right-3 max-w-[340px] w-full mx-auto",
          "sm:top-auto sm:bottom-6 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-auto sm:max-w-sm sm:mx-0"
        )}
      >
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} onDismiss={dismiss} />
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToast() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useToast must be used inside ToastProvider");
  return ctx;
}
