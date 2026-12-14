"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { folderHref } from "@/client/format";
import { errorText } from "@/client/api";
import { Avatar, Badge, Icon, cn, toast, type IconName } from "@/components/ui";
import { ACCOUNT_HREF, GROUP_TONE, isActive, navGroups, roleLabel, signOut, storageSummary, type GroupId, type Me, type StorageItem } from "./nav";
import { inboxCount, inboxLabel, useAccessSummaryValue } from "@/components/access/summary-store";
import { useWaitingCounts, waitingLabel } from "@/components/storage/waiting-store";

export const sideItemClass = (active: boolean, tone?: GroupId) =>
  cn(
    "group/item relative flex min-h-10 w-full items-center gap-3 rounded-md border-0 px-3 text-left text-body no-underline transition-[background-color,color] duration-(--duration-quick) ease-drey pointer-coarse:min-h-11",
    active ? cn("font-semibold text-ink", tone ? GROUP_TONE[tone].pill : "bg-sunken") : "bg-transparent font-medium text-muted hover:bg-sunken hover:text-ink",
  );

function SideLink({
  href,
  icon,
  active,
  tone,
  children,
  end,
  className,
}: {
  href: string;
  icon: IconName;
  active: boolean;
  tone?: GroupId;
  children: React.ReactNode;
  end?: React.ReactNode;
  className?: string;
}) {
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={cn(sideItemClass(active, tone), className)} title={typeof children === "string" ? children : undefined}>
      <Icon name={icon} size={18} duo={!!tone} className={tone && GROUP_TONE[tone].icon} />
      <span className="min-w-0 flex-1 ellipsis">{children}</span>
      {end}
    </Link>
  );
}

const OPEN_KEY = "drey.nav.open";
const OPEN_AT_FIRST: Record<GroupId, boolean> = { files: true, photos: true, sharing: true, protect: false, manage: false };

function useOpenGroups(active: GroupId | null, everything: boolean) {
  const [open, setOpen] = useState<Record<GroupId, boolean>>(OPEN_AT_FIRST);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(OPEN_KEY) ?? "null");
      if (saved && typeof saved === "object") setOpen((o) => ({ ...o, ...saved }));
    } catch {}
  }, []);
  // Arriving on a page opens its group; it can still be closed by hand afterwards.
  useEffect(() => {
    if (active) setOpen((o) => (o[active] ? o : { ...o, [active]: true }));
  }, [active]);
  const toggle = (id: GroupId) =>
    setOpen((o) => {
      const next = { ...o, [id]: !o[id] };
      try {
        localStorage.setItem(OPEN_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  return { isOpen: (id: GroupId) => everything || open[id], toggle };
}

type NavListProps = { me: Me; storage: StorageItem[]; endingSoon: number; expanded?: boolean };

export function NavList({ me, storage, endingSoon, expanded = false }: NavListProps) {
  const path = usePathname();
  const owner = me.role === "owner";
  const groups = navGroups(me.role);
  const access = useAccessSummaryValue();
  const inbox = owner ? inboxCount(access) : 0;
  const waiting = useWaitingCounts();
  const activeGroup = groups.find((g) => g.items.some((i) => isActive(i, path)))?.id ?? null;
  const { isOpen, toggle } = useOpenGroups(activeGroup, expanded);
  const unreachable = storage.filter((s) => !s.reachable);
  const several = owner && storage.length > 1;
  const storagePath = (name: string) => folderHref(name, "").replace(/\/$/, "");
  const inStorage = (name: string) => path === storagePath(name) || path.startsWith(storagePath(name) + "/");

  const end = (href: string) => {
    if (href === "/library" && unreachable.length > 0 && !several)
      return <Icon name="error" size={16} className="text-bad" label={`Can’t reach ${unreachable.map((s) => s.name).join(", ")}`} />;
    if (href === "/shares" && (inbox || endingSoon))
      return (
        <>
          {inbox > 0 && (
            <span title={`${inboxLabel(access)} waiting`} className="text-caption font-medium text-muted tnum">
              <span aria-hidden="true">{inbox > 99 ? "99+" : inbox}</span>
              <span className="sr-only">: {inboxLabel(access)} waiting</span>
            </span>
          )}
          {endingSoon > 0 && <Badge tone="warn">{endingSoon} ending</Badge>}
        </>
      );
    if (href === "/moves" && waiting?.total)
      return (
        <span title={waitingLabel(waiting)}>
          <Badge tone="warn">{waiting.total > 99 ? "99+" : waiting.total} waiting</Badge>
          <span className="sr-only">: {waitingLabel(waiting)}</span>
        </span>
      );
    return null;
  };
  // A closed group still says when something inside it is waiting.
  const closedNote: Partial<Record<GroupId, string>> = { files: "/library", sharing: "/shares", manage: "/moves" };

  return (
    <>
      {groups.map((g) => {
        const open = isOpen(g.id);
        const tone = GROUP_TONE[g.id];
        return (
          <div key={g.id} className="mt-2 first:mt-0">
            {expanded ? (
              <p className="flex min-h-8 items-center gap-2 px-3 text-label tracking-[0.06em] text-muted uppercase">
                <span aria-hidden="true" className={cn("size-1.5 rounded-full", tone.dot)} />
                {g.label}
              </p>
            ) : (
              <button
                type="button"
                aria-expanded={open}
                aria-controls={`nav-group-${g.id}`}
                onClick={() => toggle(g.id)}
                className="flex min-h-8 w-full items-center gap-2 rounded-md border-0 bg-transparent px-3 text-label tracking-[0.06em] text-muted uppercase hover:text-ink pointer-coarse:min-h-11"
              >
                <span aria-hidden="true" className={cn("size-1.5 rounded-full", tone.dot)} />
                <span className="min-w-0 flex-1 text-left">{g.label}</span>
                {!open && closedNote[g.id] && <span className="normal-case tracking-normal">{end(closedNote[g.id]!)}</span>}
                <Icon name="chev-d" size={14} className={cn("shrink-0 transition-transform duration-(--duration-quick) ease-drey motion-reduce:transition-none", !open && "-rotate-90")} />
              </button>
            )}
            <div
              id={`nav-group-${g.id}`}
              inert={!open}
              className={cn("grid transition-[grid-template-rows] duration-(--duration-base) ease-drey motion-reduce:transition-none", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}
            >
              <div className="flex min-h-0 flex-col gap-0.5 overflow-hidden">
                {g.items.map((i) => (
                  <div key={i.href} className="contents">
                    <SideLink href={i.href} icon={i.icon} tone={g.id} active={isActive(i, path) && !(several && i.href === "/library" && storage.some((s) => inStorage(s.name)))} end={end(i.href)}>
                      {i.label}
                    </SideLink>
                    {several &&
                      i.href === "/library" &&
                      storage.map((s) => (
                        <SideLink
                          key={s.id}
                          href={folderHref(s.name, "")}
                          icon="drive"
                          tone={g.id}
                          active={inStorage(s.name)}
                          className="min-h-9 pl-9 text-small"
                          end={!s.reachable && <Icon name="error" size={16} className="text-bad" label="Can’t reach" />}
                        >
                          {s.name}
                        </SideLink>
                      ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
}

export function StorageLine({ storage }: { storage: StorageItem[] }) {
  const s = storageSummary(storage);
  if (!s) return null;
  return (
    <Link
      href="/cost"
      className="group/storage flex min-h-14 items-center gap-3 rounded-md px-3 py-2 text-ink no-underline transition-colors duration-(--duration-quick) ease-drey hover:bg-sunken"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-[9px] bg-group-manage-tint text-group-manage">
        <Icon name="drive" size={18} duo />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block ellipsis text-body font-semibold tnum">
          {s.size} <span className="font-normal text-muted">stored</span>
        </span>
        <span className={cn("block ellipsis text-caption font-normal", s.trouble ? "text-bad" : "text-muted")}>{s.trouble ?? s.where}</span>
      </span>
      <Icon
        name="chev-r"
        size={14}
        className="shrink-0 text-muted opacity-0 transition-opacity duration-(--duration-quick) ease-drey group-hover/storage:opacity-100 group-focus-visible/storage:opacity-100 pointer-coarse:opacity-100"
      />
    </Link>
  );
}

export function AccountBlock({ me }: { me: Me }) {
  const path = usePathname();
  return (
    <div className="mt-3 flex flex-col gap-0.5 border-t border-line pt-3">
      <div className="flex items-center gap-2.5 px-3 pb-2">
        <Avatar name={me.name} seed={me.email} size="md" decorative />
        <span className="min-w-0 flex-1">
          <span className="block ellipsis font-semibold text-ink">{me.name}</span>
          <span className="block text-caption font-normal text-muted">{roleLabel(me.role)}</span>
        </span>
      </div>
      <SideLink href={ACCOUNT_HREF} icon="user" active={path === ACCOUNT_HREF}>
        Your account
      </SideLink>
      <button
        type="button"
        className={sideItemClass(false)}
        onClick={() => signOut().catch((e) => toast.error("Couldn’t sign out", { description: errorText(e) }))}
      >
        <Icon name="arrow-l" size={18} />
        <span>Sign out</span>
      </button>
    </div>
  );
}
