"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { calendarDayOffset, fileHref, folderHref, formatDateTime, formatEnds, formatTime, formatWhen, ROLE_LABEL } from "@/client/format";
import { riseIn } from "@/client/motion";
import { Avatar, Banner, Button, EmptyState, Icon, SectionTitle, SkeletonRows, cn, type IconName } from "@/components/ui";
import { markNotificationRead, setUnread, useUnread } from "./store";

export type NotificationItem = {
  id: number;
  type: "upload" | "invite_accepted" | "share_received" | "share_ending" | "storage";
  createdAt: number;
  readAt: number | null;
  bucketId?: number;
  bucketName?: string;
  target?: string;
  targetName?: string;
  targetType?: "bucket" | "folder" | "file";
  shareId?: number;
  actor?: string | null;
  count?: number;
  lastName?: string;
  folder?: string;
  role?: string;
  endsAt?: number;
  kind?: "user" | "link";
  who?: string | null;
  audience?: "owner" | "guest";
  reason?: "unreachable" | "scan";
  error?: string | null;
};

type Described = { body: React.ReactNode; sub?: string; href: string; avatar?: string; icon?: IconName; tone?: "warn" | "bad" | "muted" };

const DAY = 86400_000;

function targetHref(n: NotificationItem): string {
  const bucket = n.bucketName ?? "";
  const target = n.target ?? "";
  return n.targetType === "file" ? fileHref(bucket, target) : folderHref(bucket, target);
}

function endsPhrase(endsAt: number): string {
  const s = formatEnds(endsAt);
  return s.charAt(0).toLowerCase() + s.slice(1);
}

function describe(n: NotificationItem): Described {
  const target = <b className="font-semibold">{n.targetName}</b>;
  switch (n.type) {
    case "upload": {
      const who = n.actor ?? "Someone with your link";
      const count = n.count ?? 1;
      return {
        avatar: n.actor ?? undefined,
        icon: "link",
        body: (
          <>
            <b className="font-semibold">{who}</b> added {count > 1 ? `${count} files` : <b className="font-semibold">{n.lastName}</b>} to {target}
          </>
        ),
        href: folderHref(n.bucketName ?? "", n.folder ?? n.target ?? ""),
      };
    }
    case "invite_accepted":
      return {
        avatar: n.actor ?? undefined,
        body: (
          <>
            <b className="font-semibold">{n.actor}</b> accepted your invite to {target}
          </>
        ),
        href: "/shares",
      };
    case "share_received":
      return {
        avatar: n.actor ?? undefined,
        body: (
          <>
            <b className="font-semibold">{n.actor}</b> shared {target} with you
          </>
        ),
        sub: [n.role ? `As ${ROLE_LABEL[n.role] ?? n.role}` : "", n.endsAt ? formatEnds(n.endsAt) : ""].filter(Boolean).join(" · "),
        href: targetHref(n),
      };
    case "share_ending": {
      const when = n.endsAt ? endsPhrase(n.endsAt) : "ends soon";
      const lead =
        n.audience === "guest" ? (
          <>Your access to {target}</>
        ) : n.kind === "link" ? (
          <>Link to {target}</>
        ) : (
          <>
            <b className="font-semibold">{n.who ?? "A guest"}</b>’s access to {target}
          </>
        );
      return {
        icon: "clock-end",
        tone: "warn",
        body: (
          <>
            {lead} {when}
          </>
        ),
        sub: n.audience === "guest" ? "Download anything you want to keep, or ask for more time." : undefined,
        href: n.audience === "guest" ? targetHref(n) : "/shares",
      };
    }
    case "storage":
      return {
        icon: "warning",
        tone: "bad",
        body:
          n.reason === "scan" ? (
            <>
              Drey couldn’t finish looking through <b className="font-semibold">{n.bucketName}</b>
            </>
          ) : (
            <>
              <b className="font-semibold">{n.bucketName}</b> can’t be reached
            </>
          ),
        sub: n.error ?? undefined,
        href: "/settings/storage",
      };
  }
}

function ExtendShare({ n, onDone }: { n: NotificationItem; onDone: (endsAt: number) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const next = (n.endsAt ?? Date.now()) + 7 * DAY;
  async function extend() {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ share: { endsAt: number } }>(`/shares/${n.shareId}`, { method: "PATCH", body: { endsAt: next } });
      onDone(r.share.endsAt ?? next);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="relative z-10 mt-2 flex flex-wrap items-center gap-2">
      <Button size="sm" type="button" icon={error ? "refresh" : "clock"} loading={busy} onClick={extend}>
        {error ? "Try again" : busy ? "Extending" : "Extend 7 days"}
      </Button>
      <span className="text-caption font-normal text-muted">{error || `Then ${endsPhrase(next)}`}</span>
    </div>
  );
}

function Row({ n, today, onOpen, onExtended }: { n: NotificationItem; today: boolean; onOpen: () => void; onExtended: (endsAt: number) => void }) {
  const d = describe(n);
  const unread = !n.readAt;
  const canExtend = n.type === "share_ending" && n.audience === "owner" && !!n.shareId && (n.endsAt ?? 0) > Date.now();
  return (
    <li className={cn("relative flex items-start gap-3 border-t border-line px-4 py-3 first:border-t-0", unread ? "bg-selected" : "hover:bg-sunken")}>
      {d.avatar ? (
        <Avatar name={d.avatar} size="md" decorative />
      ) : (
        <span
          aria-hidden="true"
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-[9px]",
            d.tone === "warn" ? "bg-warn-tint text-warn" : d.tone === "bad" ? "bg-bad-tint text-bad" : "bg-sunken text-muted",
          )}
        >
          <Icon name={d.icon ?? "bell"} size={16} />
        </span>
      )}
      <div className="min-w-0 flex-1 text-body text-ink">
        <Link href={d.href} onClick={onOpen} className="text-ink no-underline after:absolute after:inset-0 after:content-['']">
          {unread && <span className="sr-only">Unread: </span>}
          {d.body}
        </Link>
        {d.sub && <p className="mt-0.5 text-small break-words text-muted">{d.sub}</p>}
        <p className="mt-0.5 text-caption font-normal text-muted" title={formatDateTime(n.createdAt)}>
          {today ? formatTime(n.createdAt) : formatWhen(n.createdAt)}
        </p>
        {canExtend && <ExtendShare n={n} onDone={onExtended} />}
        {n.type === "storage" && (
          <div className="relative z-10 mt-2">
            <Button size="sm" href="/settings/storage" icon="wrench" onClick={onOpen}>
              Check storage
            </Button>
          </div>
        )}
      </div>
      {unread && <span aria-hidden="true" className="mt-2 size-2 shrink-0 rounded-full bg-action" />}
    </li>
  );
}

export function NotificationList({ compact = false, onNavigate }: { compact?: boolean; onNavigate?: () => void }) {
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const [error, setError] = useState("");
  const [more, setMore] = useState<"idle" | "loading" | "done" | "error">("idle");
  const unread = useUnread();
  const seen = useRef(unread);
  const listRef = useRef<HTMLDivElement>(null);
  const animated = useRef(false);
  const limit = compact ? 20 : 30;

  const load = useCallback(() => {
    setError("");
    api<{ notifications: NotificationItem[]; unread: number }>(`/notifications?limit=${limit}`).then(
      (r) => {
        setItems(r.notifications);
        setUnread(r.unread);
        seen.current = r.unread;
        setMore(r.notifications.length < limit ? "done" : "idle");
      },
      (e) => setError(errorText(e)),
    );
  }, [limit]);

  useEffect(load, [load]);

  useEffect(() => {
    if (unread > seen.current) load();
    seen.current = unread;
  }, [unread, load]);

  useEffect(() => {
    if (!items?.length || animated.current || !listRef.current) return;
    animated.current = true;
    const t = riseIn(listRef.current.querySelectorAll("li"), { max: 8 });
    return () => void t?.progress(1).kill();
  }, [items]);

  function loadMore() {
    if (!items?.length) return;
    setMore("loading");
    api<{ notifications: NotificationItem[] }>(`/notifications?limit=${limit}&before=${items[items.length - 1].id}`).then(
      (r) => {
        setItems((prev) => [...(prev ?? []), ...r.notifications]);
        setMore(r.notifications.length < limit ? "done" : "idle");
      },
      () => setMore("error"),
    );
  }

  function open(n: NotificationItem) {
    if (!n.readAt) {
      setItems((prev) => prev?.map((x) => (x.id === n.id ? { ...x, readAt: Date.now() } : x)) ?? prev);
      seen.current = Math.max(0, seen.current - 1);
      void markNotificationRead(n.id);
    }
    onNavigate?.();
  }

  function extended(n: NotificationItem, endsAt: number) {
    setItems((prev) => prev?.map((x) => (x.id === n.id ? { ...x, endsAt, readAt: x.readAt ?? Date.now() } : x)) ?? prev);
    if (!n.readAt) {
      seen.current = Math.max(0, seen.current - 1);
      void markNotificationRead(n.id);
    }
  }

  if (error && !items) {
    return (
      <div className={compact ? "p-4" : ""}>
        <Banner
          tone="bad"
          title="Couldn’t load notifications"
          action={
            <Button size="sm" type="button" icon="refresh" onClick={load}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      </div>
    );
  }
  if (!items) return <SkeletonRows rows={compact ? 4 : 6} label="Loading notifications" />;
  if (!items.length) {
    return (
      <EmptyState
        pose="sleeping"
        size="compact"
        bare={compact}
        title="All quiet"
        description="When someone adds files, accepts an invite, or a share is about to end, you’ll see it here."
        drawKey="notifications"
      />
    );
  }

  const today = items.filter((n) => calendarDayOffset(n.createdAt) === 0);
  const earlier = items.filter((n) => calendarDayOffset(n.createdAt) !== 0);
  const groups = [
    { label: "Today", list: today, today: true },
    { label: "Earlier", list: earlier, today: false },
  ].filter((g) => g.list.length);

  return (
    <div ref={listRef}>
      {groups.map((g) => (
        <section key={g.label} aria-label={g.label}>
          <SectionTitle className="px-4 pt-3 pb-1.5">{g.label}</SectionTitle>
          <ul className="m-0 list-none p-0">
            {g.list.map((n) => (
              <Row key={n.id} n={n} today={g.today} onOpen={() => open(n)} onExtended={(endsAt) => extended(n, endsAt)} />
            ))}
          </ul>
        </section>
      ))}
      {!compact && more !== "done" && (
        <div className="flex items-center justify-center gap-3 border-t border-line p-4">
          {more === "error" && <span className="text-small text-bad">Couldn’t load more.</span>}
          <Button type="button" size="sm" loading={more === "loading"} icon={more === "error" ? "refresh" : undefined} onClick={loadMore}>
            {more === "error" ? "Try again" : "Show older"}
          </Button>
        </div>
      )}
    </div>
  );
}
