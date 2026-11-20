"use client";

import { useEffect } from "react";
// Loads early so the install prompt is caught before the Account page mounts.
import "@/components/auth/InstallApp";

export function RegisterServiceWorker() {
  useEffect(() => {
    if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);
  return null;
}
