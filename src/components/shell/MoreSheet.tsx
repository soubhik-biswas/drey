"use client";

import { useEffect, useRef } from "react";
import { ownName } from "./own-name";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, SectionTitle, Sheet, type IconName } from "@/components/ui";
import { AccountBlock, NavList, StorageMeter, sideItemClass } from "./NavList";
import type { Me, StorageItem } from "./nav";

const SIGN_IN_SETTINGS: { href: string; label: string; icon: IconName }[] = [
  { href: "/settings#sign-in", label: "Email sign-in links", icon: "mail" },
  { href: "/settings#two-step", label: "Two-step policy", icon: "shield-check" },
];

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
        <NavList me={me} storage={storage} endingSoon={endingSoon} />
        {me.role === "owner" && (
          <>
            <SectionTitle className="mx-3 mt-4 mb-1.5">Sign-in settings</SectionTitle>
            {SIGN_IN_SETTINGS.map((s) => (
              // Hash links keep the same path, so the sheet closes itself here.
              <Link key={s.href} href={s.href} className={sideItemClass(false)} onClick={() => onOpenChange(false)}>
                <Icon name={s.icon} size={18} />
                <span className="min-w-0 flex-1 ellipsis">{s.label}</span>
              </Link>
            ))}
            <StorageMeter storage={storage} />
          </>
        )}
        <AccountBlock me={me} />
      </nav>
    </Sheet>
  );
}
