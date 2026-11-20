"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { Sheet } from "@/components/ui";
import { AccountBlock, NavList, StorageMeter } from "./NavList";
import type { Me, StorageItem } from "./nav";

export function MoreSheet({
  open,
  onOpenChange,
  me,
  storage,
  endingSoon,
  dreyName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  me: Me;
  storage: StorageItem[];
  endingSoon: number;
  dreyName: string;
}) {
  const path = usePathname();
  const change = useRef(onOpenChange);
  change.current = onOpenChange;
  useEffect(() => {
    change.current(false);
  }, [path]);
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Everything in Drey" description={dreyName}>
      <nav aria-label="All pages" className="flex flex-col gap-0.5">
        <NavList me={me} storage={storage} endingSoon={endingSoon} />
        {me.role === "owner" && <StorageMeter storage={storage} />}
        <AccountBlock me={me} />
      </nav>
    </Sheet>
  );
}
