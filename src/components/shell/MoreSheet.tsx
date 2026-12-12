"use client";

import { useEffect, useRef } from "react";
import { ownName } from "./own-name";
import { usePathname } from "next/navigation";
import { Sheet } from "@/components/ui";
import { AccountBlock, NavList, StorageLine } from "./NavList";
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
    <Sheet open={open} onOpenChange={onOpenChange} title="Everything in Drey" description={ownName(dreyName) ?? undefined}>
      <nav aria-label="All pages" className="flex flex-col gap-0.5">
        <NavList me={me} storage={storage} endingSoon={endingSoon} expanded />
        {me.role === "owner" && <StorageLine storage={storage} />}
        <AccountBlock me={me} />
      </nav>
    </Sheet>
  );
}
