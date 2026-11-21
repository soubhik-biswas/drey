"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { api } from "@/client/api";
import { TabLinks } from "@/components/ui";

export type AccessSummary = { requests: number; reports: number; review: { everyDays: number; doneAt: number | null; dueAt: number | null; due: boolean } };

export function useAccessSummary(version = 0) {
  const [summary, setSummary] = useState<AccessSummary | null>(null);
  useEffect(() => {
    let live = true;
    api<AccessSummary>("/access/summary").then(
      (s) => live && setSummary(s),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [version]);
  return summary;
}

export function AccessTabs({ version = 0 }: { version?: number }) {
  const path = usePathname();
  const s = useAccessSummary(version);
  return (
    <TabLinks
      aria-label="Access"
      items={[
        { href: "/access", label: "Review", active: path === "/access" },
        { href: "/access/requests", label: "Requests", count: s?.requests || undefined },
        { href: "/access/reports", label: "Reports", count: s?.reports || undefined },
      ]}
    />
  );
}
