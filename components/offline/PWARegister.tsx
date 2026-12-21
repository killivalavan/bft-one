"use client";

import { useEffect } from "react";
import { resolveCanonicalHostname } from "@/lib/tenant/hostnameResolver";

export function PWARegister() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

    // Never install the offline POS service worker on the public marketing website.
    const hostKind = resolveCanonicalHostname(window.location.host)?.kind;
    if (hostKind === "marketing") return;

    const registerSW = () => {
      navigator.serviceWorker
        .register("/sw.js")
        .then(() => {
          // Service worker registered for workspace / platform hosts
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
  }, []);

  return null;
}
