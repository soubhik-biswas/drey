"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { Icon, Logo, cn } from "@/components/ui";
import { NavList, StorageMeter } from "@/components/shell/NavList";
import { MoreSheet } from "@/components/shell/MoreSheet";
import { isActive, isViewerPath, navItems, type Me, type StorageItem } from "@/components/shell/nav";

type Props = {
  dreyName: string;
  me: Me;
  buckets: StorageItem[];
  endingSoon: number;
};

const homeHref = (me: Me) => (me.role === "owner" ? "/library" : "/shared");

export function Sidebar({ dreyName, me, buckets, endingSoon }: Props) {
  const path = usePathname();
  const owner = me.role === "owner";
  if (isViewerPath(path)) return null;
  return (
    <>
      <aside className="sticky top-0 flex h-dvh w-(--sidebar-width) shrink-0 flex-col border-r border-line bg-paper max-lg:hidden">
        <div className="flex shrink-0 flex-col px-6 pt-5 pb-4">
          <Link href={homeHref(me)} className="inline-flex items-center gap-1.5 self-start rounded-sm text-ink no-underline">
            <Logo size={29} decorative />
            <span className="pt-[3px] font-hand text-[26px] leading-none font-bold tracking-[-0.01em]">drey</span>
            <span className="sr-only">, go to {owner ? "Library" : "Shared with you"}</span>
          </Link>
          <span className="mt-1 ellipsis text-caption font-normal text-muted" title={dreyName}>
            {dreyName}
          </span>
        </div>
        <nav aria-label="Drive" className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain px-3 pb-4">
          <NavList me={me} storage={buckets} endingSoon={endingSoon} />
          {owner && (
            <div className="mt-auto pt-4">
              <StorageMeter storage={buckets} />
            </div>
          )}
        </nav>
      </aside>
      <Rail dreyName={dreyName} me={me} buckets={buckets} endingSoon={endingSoon} />
    </>
  );
}

function Rail({ dreyName, me, buckets, endingSoon }: Props) {
  const path = usePathname();
  const [more, setMore] = useState(false);
  const items = navItems(me.role).filter((i) => i.href !== "/search");
  const item = "flex w-full flex-col items-center gap-1 rounded-md border-0 bg-transparent px-1 py-2 text-center text-[11px] leading-[14px] font-semibold no-underline";
  const box = (active: boolean) =>
    cn(
      "relative inline-flex size-10 items-center justify-center rounded-md transition-[background-color] duration-(--duration-quick) ease-drey",
      active ? "bg-surface text-ink shadow-xs" : "group-hover:bg-sunken",
    );
  return (
    <aside className="sticky top-0 flex h-dvh w-(--rail-width) shrink-0 flex-col items-center border-r border-line bg-paper py-4 max-md:hidden lg:hidden">
      <Link href={homeHref(me)} className="rounded-sm text-ink no-underline" aria-label={`Drey, go to ${me.role === "owner" ? "Library" : "Shared with you"}`}>
        <Logo size={34} decorative />
      </Link>
      <nav aria-label="Drive" className="mt-4 flex min-h-0 w-full flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain px-2">
        {items.map((i) => {
          const active = isActive(i, path);
          return (
            <Link key={i.href} href={i.href} aria-current={active ? "page" : undefined} title={i.label} className={cn("group", item, active ? "text-ink" : "text-muted hover:text-ink")}>
              <span className={box(active)}>
                <Icon name={i.icon} size={18} />
                {i.href === "/shares" && endingSoon > 0 && (
                  <span aria-hidden="true" className="absolute -top-1.5 -right-2.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-warn-tint px-1.5 text-[11px] leading-none font-semibold text-warn tnum">
                    {endingSoon}
                  </span>
                )}
              </span>
              {i.short}
              {i.href === "/shares" && endingSoon > 0 && <span className="sr-only">, {endingSoon} ending soon</span>}
            </Link>
          );
        })}
        <button type="button" onClick={() => setMore(true)} aria-haspopup="dialog" className={cn("group mt-auto text-muted hover:text-ink", item)}>
          <span className={box(false)}>
            <Icon name="menu" size={18} />
          </span>
          More
        </button>
      </nav>
      <MoreSheet open={more} onOpenChange={setMore} me={me} storage={buckets} endingSoon={endingSoon} dreyName={dreyName} />
    </aside>
  );
}
