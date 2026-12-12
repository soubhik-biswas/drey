"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/client/api";
import { deviceTimeZone } from "@/client/time-zones";

// Installs made before setup asked for a time zone take the owner's on their next visit.
export function AdoptTimeZone() {
  const router = useRouter();
  useEffect(() => {
    api<{ adopted: boolean }>("/settings/time-zone/adopt", { body: { timeZone: deviceTimeZone() } })
      .then((r) => r.adopted && router.refresh())
      .catch(() => {});
  }, [router]);
  return null;
}
