"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useUser } from "@/lib/hooks/useUser";
import { resolveCanonicalHostname } from "@/lib/tenant/hostnameResolver";

const PUBLIC_AUTH_PATHS = [
  "/login",
  "/set-password",
  "/reset-password",
  "/super-admin-login",
  "/super-admin/login",
  "/tenant-not-found",
  "/site",
];

function isPublicOrAuthPath(pathname: string | null): boolean {
  if (!pathname) return false;
  return PUBLIC_AUTH_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export function PWARegister() {
  const pathname = usePathname();
  const { user, loading } = useUser();

  useEffect(() => {
    if (typeof window === "undefined" || loading) return;

    const hostKind = resolveCanonicalHostname(window.location.host)?.kind;
    const canEnablePWA =
      hostKind !== "marketing" && Boolean(user) && !isPublicOrAuthPath(pathname);

    // Manage <link rel="manifest"> dynamically so /login and marketing pages never offer install
    const existingManifest = document.querySelector<HTMLLinkElement>(
      'link[rel="manifest"][data-cc-dynamic="true"]'
    );

    if (!canEnablePWA) {
      if (existingManifest) existingManifest.remove();
      const blockInstallPrompt = (e: Event) => {
        e.preventDefault();
      };
      window.addEventListener("beforeinstallprompt", blockInstallPrompt);
      return () => {
        window.removeEventListener("beforeinstallprompt", blockInstallPrompt);
      };
    }

    if (!existingManifest) {
      const link = document.createElement("link");
      link.rel = "manifest";
      link.href = "/manifest.json";
      link.dataset.ccDynamic = "true";
      document.head.appendChild(link);
    }

    if (!("serviceWorker" in navigator)) return;

    const registerSW = () => {
      navigator.serviceWorker
        .register("/sw.js")
        .then(() => {
          // Service worker registered for authenticated workspace host
        })
        .catch((err) => {
          console.warn("[PWA] Service Worker registration notice:", err);
        });
    };

    if (document.readyState === "complete") {
      registerSW();
    } else {
      window.addEventListener("load", registerSW);
      return () => window.removeEventListener("load", registerSW);
    }
  }, [user, loading, pathname]);

  return null;
}
