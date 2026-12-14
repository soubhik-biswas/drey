"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Icon, cn, useMediaQuery } from "@/components/ui";
import { MoreSheet } from "./MoreSheet";
import { UploadButton } from "./UploadButton";
import { GROUP_TONE, currentMark, isActive, isViewerPath, navItems, uploadFloatsOn, type GroupId, type Me, type StorageItem } from "./nav";
import { inboxCount, inboxLabel, useAccessSummaryValue } from "@/components/access/summary-store";

const BAR_HREFS = { owner: ["/home", "/library", "/photos", "/shares"], guest: ["/home", "/shared", "/photos", "/backup"] };

export function PhoneBottomBar({ me, storage, endingSoon, dreyName }: { me: Me; storage: StorageItem[]; endingSoon: number; dreyName: string }) {
  const path = usePathname();
  const [more, setMore] = useState(false);
  const phone = useMediaQuery("(max-width: 767px)");
  const hrefs = BAR_HREFS[me.role];
  const all = navItems(me.role);
  const items = all.filter((i) => hrefs.includes(i.href));
  const onBar = items.some((i) => isActive(i, path));
  const inMore = !onBar && all.some((i) => !hrefs.includes(i.href) && isActive(i, path));
  const viewer = isViewerPath(path);
  const access = useAccessSummaryValue();
  const inbox = me.role === "owner" ? inboxCount(access) : 0;

  useEffect(() => {
    if (!phone || viewer) return;
    const root = document.documentElement;
    root.style.setProperty("--toast-offset", "96px");
    return () => {
      root.style.removeProperty("--toast-offset");
    };
  }, [phone, viewer]);

  // The file viewer covers the screen and brings its own action bar.
  if (viewer) {
    if (more) setMore(false);
    return null;
  }

  const cls = (active: boolean) =>
    cn("relative flex min-w-0 flex-1 flex-col items-center justify-center gap-[3px] rounded-sm border-0 bg-transparent text-[11px] leading-[14px] no-underline", currentMark(active).label);
  const bar = (active: boolean, group?: GroupId) => {
    const tone = currentMark(active, group).bar;
    return tone && <span aria-hidden="true" className={cn("absolute -top-2 left-1/2 h-[3px] w-8 -translate-x-1/2 rounded-b-full", tone)} />;
  };

  return (
    <>
      {uploadFloatsOn(path) && <UploadButton variant="fab" />}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 flex min-h-(--bottombar-height) border-t border-line bg-surface px-2 pt-2 pb-[max(22px,var(--safe-bottom))] md:hidden"
      >
        {items.map((i) => {
          const active = isActive(i, path);
          const sharing = i.href === "/shares";
          const count = sharing ? (inbox > 0 ? inbox : endingSoon) : 0;
          const said = sharing ? [inbox > 0 ? `${inboxLabel(access)} waiting` : "", endingSoon > 0 ? `${endingSoon} ending soon` : ""].filter(Boolean).join(", ") : "";
          return (
            <Link key={i.href} href={i.href} aria-current={active ? "page" : undefined} className={cls(active)}>
              {bar(active, i.group)}
              <span className="relative">
                {active && <span aria-hidden="true" className={cn("absolute -inset-x-3 -inset-y-0.5 rounded-full", GROUP_TONE[i.group].pill)} />}
                <Icon name={i.icon} size={22} duo className={cn("relative", GROUP_TONE[i.group].icon)} />
                {count > 0 && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute -top-1 -right-2.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none font-semibold tnum",
                      inbox > 0 ? "bg-selected text-link" : "bg-warn-tint text-warn",
                    )}
                  >
                    {count > 99 ? "99+" : count}
                  </span>
                )}
              </span>
              {i.short}
              {said && <span className="sr-only">, {said}</span>}
            </Link>
          );
        })}
        <button type="button" onClick={() => setMore(true)} aria-haspopup="dialog" className={cls(inMore)}>
          {bar(inMore)}
          <span className="relative">
            <Icon name="menu" size={22} />
          </span>
          More
        </button>
      </nav>
      <MoreSheet open={more} onOpenChange={setMore} me={me} storage={storage} endingSoon={endingSoon} dreyName={dreyName} />
    </>
  );
}
