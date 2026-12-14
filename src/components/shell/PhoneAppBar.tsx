"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { IconButton, Logo, cn } from "@/components/ui";
import { AccountMenu } from "./AccountMenu";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { openPalette } from "./palette-store";
import { usePageEntry } from "./title-store";
import { parentOf, titleFor, useGoUp, useTrackPath } from "./back";
import { isViewerPath, type Me } from "./nav";

export function PhoneAppBar({ me }: { me: Me }) {
  const path = usePathname();
  useTrackPath();
  const entry = usePageEntry();
  const back = entry?.back !== undefined ? entry.back : parentOf(path, me.role);
  // Until the page publishes its own title, the bar names the page from its address so it doesn't swap logo for title.
  const title = entry?.title ?? (path === "/home" ? null : titleFor(path, me.role));
  const goUp = useGoUp(back);
  if (isViewerPath(path)) return null;
  const long = typeof title === "string" && title.length > (back ? 14 : 18);
  return (
    <header className="sticky top-0 z-20 shrink-0 bg-paper pt-safe md:hidden">
      <div className={cn("flex min-h-14 items-center gap-2 pr-2", back ? "pl-1" : "pl-4")}>
        {back && <IconButton icon="arrow-l" label={back.history || !back.label ? "Back" : `Back to ${back.label}`} tooltip={false} onClick={goUp} />}
        {title !== null ? (
          // The page keeps its own h1 for screen readers, so this copy is visual only.
          <p
            aria-hidden="true"
            title={typeof title === "string" ? title : undefined}
            className={cn(
              "min-w-0 flex-1 font-semibold tracking-[-0.01em] text-ink",
              long ? "line-clamp-2 py-1 text-[17px] leading-[22px] [overflow-wrap:anywhere]" : "ellipsis text-[22px] leading-7",
            )}
          >
            {title}
          </p>
        ) : back ? (
          <span className="flex-1" />
        ) : (
          <>
            <Link href="/home" className="inline-flex items-center gap-1.5 rounded-sm text-ink no-underline" aria-label="Drey, go to Home">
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
