"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { IconButton, Logo } from "@/components/ui";
import { AccountMenu } from "./AccountMenu";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { openPalette } from "./palette-store";
import { usePageTitle } from "./title-store";
import { isViewerPath, type Me } from "./nav";

export function PhoneAppBar({ me }: { me: Me }) {
  const path = usePathname();
  const title = usePageTitle();
  if (isViewerPath(path)) return null;
  const home = me.role === "owner" ? "/library" : "/shared";
  return (
    <header className="sticky top-0 z-20 shrink-0 bg-paper pt-safe md:hidden">
      <div className="flex h-14 items-center gap-2 pr-2 pl-4">
        {title !== null ? (
          // The page keeps its own h1 for screen readers, so this copy is visual only.
          <p aria-hidden="true" className="min-w-0 flex-1 ellipsis text-[22px] leading-7 font-semibold tracking-[-0.01em] text-ink">
            {title}
          </p>
        ) : (
          <>
            <Link href={home} className="inline-flex items-center gap-1.5 rounded-sm text-ink no-underline" aria-label={`Drey, go to ${me.role === "owner" ? "Library" : "Shared with you"}`}>
              <Logo size={26} decorative />
              <span aria-hidden="true" className="pt-[3px] font-hand text-[22px] leading-none font-bold tracking-[-0.01em]">
                drey
              </span>
            </Link>
            <span className="flex-1" />
          </>
        )}
        <IconButton icon="search" label="Search" tooltip={false} onClick={openPalette} />
        <NotificationBell />
        <AccountMenu me={me} size="md" />
      </div>
    </header>
  );
}
