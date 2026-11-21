"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { TabLinks } from "@/components/ui";
import { refreshAccessSummary, useAccessSummaryValue, type AccessSummary } from "./summary-store";

export type { AccessSummary };

export function useAccessSummary(version = 0) {
  useEffect(() => {
    void refreshAccessSummary();
  }, [version]);
  return useAccessSummaryValue();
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
