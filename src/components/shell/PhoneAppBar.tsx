"use client";

import Link from "next/link";
import { IconButton, Logo } from "@/components/ui";
import { AccountMenu } from "./AccountMenu";
import { openPalette } from "./palette-store";
import type { Me } from "./nav";

export function PhoneAppBar({ me }: { me: Me }) {
  const home = me.role === "owner" ? "/library" : "/shared";
  return (
    <header className="sticky top-0 z-20 shrink-0 bg-paper pt-safe md:hidden">
      <div className="flex h-14 items-center gap-2 pr-2 pl-4">
        <Link href={home} className="inline-flex items-center gap-1.5 rounded-sm text-ink no-underline" aria-label={`Drey, go to ${me.role === "owner" ? "Library" : "Shared with you"}`}>
          <Logo size={26} decorative />
          <span aria-hidden="true" className="pt-[3px] font-hand text-[22px] leading-none font-bold tracking-[-0.01em]">
            drey
          </span>
        </Link>
        <span className="flex-1" />
        <IconButton icon="search" label="Search" tooltip={false} onClick={openPalette} />
        <AccountMenu me={me} size="md" />
      </div>
    </header>
  );
}
