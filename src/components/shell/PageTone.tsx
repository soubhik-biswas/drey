"use client";

import { usePathname } from "next/navigation";
import { ToneScope } from "@/components/ui";
import { groupOfPath, type Role } from "./nav";

export function PageTone({ role, children }: { role: Role; children: React.ReactNode }) {
  return <ToneScope tone={groupOfPath(usePathname(), role)}>{children}</ToneScope>;
}
