"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { folderHref, formatBytes } from "@/client/format";
import { errorText } from "@/client/api";
import { Avatar, Badge, Icon, Kbd, Meter, SectionTitle, cn, toast, type IconName } from "@/components/ui";
import { ACCOUNT_HREF, CONNECT_HREF, isActive, navItems, roleLabel, signOut, type Me, type NavSearch, type StorageItem } from "./nav";
import { useShortcutLabel } from "./palette-store";
import { useUnread } from "@/components/notifications/store";
import { inboxCount, inboxLabel, useAccessSummaryValue } from "@/components/access/summary-store";
import { WithNavSearch } from "./nav-search";
import { useWaitingCounts, waitingLabel } from "@/components/storage/waiting-store";

export const sideItemClass = (active: boolean) =>
  cn(
    "relative flex min-h-10 w-full items-center gap-3 rounded-md border-0 bg-transparent px-3 text-left text-body font-medium text-muted no-underline transition-[background-color,color] duration-(--duration-quick) ease-drey pointer-coarse:min-h-11",
    active ? "bg-surface font-semibold text-ink shadow-xs" : "hover:bg-sunken hover:text-ink",
  );

export function Underline() {
  return (
    <svg viewBox="0 0 60 6" preserveAspectRatio="none" aria-hidden="true" className="pointer-events-none absolute bottom-[5px] left-[42px] h-1.5 w-14">
      <path d="M1 4c10-2.4 22-2.6 33-1.6S52 4.4 59 2.6" fill="none" stroke="var(--brass)" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function SideLink({ href, icon, active, children, end }: { href: string; icon: IconName; active: boolean; children: React.ReactNode; end?: React.ReactNode }) {
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={sideItemClass(active)}>
      <Icon name={icon} size={18} />
      <span className="min-w-0 flex-1 ellipsis">{children}</span>
      {end}
      {active && <Underline />}
    </Link>
  );
}

type NavListProps = { me: Me; storage: StorageItem[]; endingSoon: number };

export function NavList(props: NavListProps) {
  return <WithNavSearch>{(search) => <NavLinks {...props} search={search} />}</WithNavSearch>;
}

function NavLinks({ me, storage, endingSoon, search }: NavListProps & { search: NavSearch }) {
  const path = usePathname();
  const shortcut = useShortcutLabel();
  const owner = me.role === "owner";
  const items = navItems(me.role);
  const unread = useUnread();
  const access = useAccessSummaryValue();
  const inbox = owner ? inboxCount(access) : 0;
  const waiting = useWaitingCounts();
  const end = (href: string) => {
    if (href === "/notifications" && unread) return <Badge tone="link">{unread > 99 ? "99+" : unread} new</Badge>;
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
    if (href === "/search") return <Kbd className="pointer-coarse:hidden">{shortcut}</Kbd>;
    return null;
  };
  return (
    <>
      {items
        .filter((i) => i.group === "main")
        .map((i) => (
          <SideLink key={i.href} href={i.href} icon={i.icon} active={isActive(i, path, search)} end={end(i.href)}>
            {i.label}
          </SideLink>
        ))}
      {owner && (
        <>
          <SectionTitle className="mx-3 mt-4 mb-1.5">Storage</SectionTitle>
          {storage.map((s) => (
            <Link key={s.id} href={folderHref(s.name, "")} className={sideItemClass(false)} title={s.name}>
              <Icon name="drive" size={18} />
              <span className="min-w-0 flex-1 ellipsis">{s.name}</span>
              {!s.reachable && <Icon name="error" size={16} className="text-bad" label="Can’t reach" />}
            </Link>
          ))}
          <SideLink href={CONNECT_HREF} icon="plus" active={path === CONNECT_HREF || path.startsWith(CONNECT_HREF + "/")}>
            Connect storage
          </SideLink>
          <SectionTitle className="mx-3 mt-4 mb-1.5">Owner</SectionTitle>
          {items
            .filter((i) => i.group === "owner")
            .map((i) => (
              <SideLink key={i.href} href={i.href} icon={i.icon} active={isActive(i, path, search)} end={end(i.href)}>
                {i.label}
              </SideLink>
            ))}
        </>
      )}
    </>
  );
}

export function StorageMeter({ storage }: { storage: StorageItem[] }) {
  if (!storage.length) return null;
  const total = storage.reduce((a, s) => a + s.bytes, 0);
  return (
    <div className="px-3 pt-3.5 pb-1">
      <p className="text-small font-semibold text-ink">{formatBytes(total)} stored</p>
      {total > 0 && <Meter className="mt-2.5" label="Storage" legend={false} animateKey="sidebar" segments={[{ value: total, tone: "action", label: "Stored", display: formatBytes(total) }]} />}
      {storage.length > 1 && (
        <p className="mt-2 text-caption font-normal text-muted">
          Across {storage.length} storage connections
        </p>
      )}
    </div>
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
