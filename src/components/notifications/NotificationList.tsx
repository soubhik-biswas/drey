"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { useCurrency } from "@/client/currency";
import { calendarDayOffset, fileHref, folderHref, formatBytes, formatDateTime, formatEnds, formatTime, formatWhen, plural, ROLE_LABEL } from "@/client/format";
import { riseIn } from "@/client/motion";
import { Avatar, Badge, Banner, Button, EmptyState, Icon, ListSkeleton, SectionTitle, cn, type IconName } from "@/components/ui";
import { RequestActions, type RequestOutcome } from "./RequestActions";
import { markNotificationRead, refreshUnread, setRequests, setUnread, useUnread } from "./store";

export type NotificationItem = {
  id: number;
  type: "upload" | "album_add" | "invite_accepted" | "share_received" | "share_ending" | "storage" | "access_request" | "budget" | "big_delete" | "guard";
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
  who?: string | null;
  audience?: "owner" | "guest";
  reason?: "unreachable" | "scan";
  error?: string | null;
  requestId?: number;
  fileRequestId?: number;
  fileRequestTitle?: string;
  batch?: string;
  name?: string;
  email?: string;
  message?: string | null;
  guest?: boolean;
  status?: "open" | "approved" | "declined" | "gone";
  level?: "near" | "over";
  usd?: number;
  budget?: number;
  files?: number;
  bytes?: number;
  kind?: "user" | "link" | "paused_delete" | "delete_approved" | "delete_declined" | "upload_limit" | "move_request" | "move_approved" | "move_declined" | "link_paused";
  pausedId?: number;
  place?: string;
  limitGb?: number;
  albumId?: number;
  albumName?: string;
  contributorId?: number;
  eventId?: number;
  note?: string | null;
  early?: number;
  restored?: number;
  moveKind?: "bring_back" | "change";
  readyBy?: number | null;
};

const PLACE_WORDS: Record<string, string> = { ready: "Ready", archive: "Archive", freeze: "Deep freeze" };

type ListResponse = { notifications: NotificationItem[]; unread: number; requests?: number | null };
type Described = { body: React.ReactNode; sub?: React.ReactNode; href: string; avatar?: string; icon?: IconName; tone?: "warn" | "bad" | "muted" };

const DAY = 86400_000;
const LIVE_MS = 15_000;

function targetHref(n: NotificationItem): string {
  const bucket = n.bucketName ?? "";
  const target = n.target ?? "";
  return n.targetType === "file" ? fileHref(bucket, target) : folderHref(bucket, target);
}

function endsPhrase(endsAt: number): string {
  const s = formatEnds(endsAt);
  return s.charAt(0).toLowerCase() + s.slice(1);
}

function describe(n: NotificationItem, money: (usd: number) => string): Described {
  const target = <b className="font-semibold">{n.targetName}</b>;
  switch (n.type) {
    case "upload": {
      const count = n.count ?? 1;
      if (n.fileRequestId) {
        return {
          avatar: n.actor ?? undefined,
          icon: "inbox-in",
          body: (
            <>
              <b className="font-semibold">{n.actor ?? "Someone"}</b> sent {count > 1 ? plural(count, "file") : <b className="font-semibold">{n.lastName}</b>} to {target} through your file request
            </>
          ),
          sub: n.fileRequestTitle ? `“${n.fileRequestTitle}”` : undefined,
          href: folderHref(n.bucketName ?? "", n.folder ?? n.target ?? ""),
        };
      }
      const who = n.actor ?? "Someone with your link";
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
    case "album_add": {
      const count = n.count ?? 1;
      return {
        avatar: n.actor ?? undefined,
        icon: "album",
        body: (
          <>
            <b className="font-semibold">{n.actor ?? "Someone"}</b> added {count > 1 ? `${count.toLocaleString("en-GB")} photos and videos` : <b className="font-semibold">{n.lastName}</b>} to{" "}
            <b className="font-semibold">{n.albumName}</b>
          </>
        ),
        sub: n.note ? <span className="font-hand text-[16px] leading-[1.3] text-ink">“{n.note}”</span> : undefined,
        href: `/albums/${n.albumId}`,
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
    case "access_request":
      return {
        avatar: n.name,
        body: (
          <>
            <b className="font-semibold">{n.name}</b> asked for access to {target}
          </>
        ),
        sub: n.message ? `“${n.message}”` : n.email,
        href: "/access/requests",
      };
    case "budget": {
      const usd = n.usd ?? 0;
      const budget = n.budget ?? 0;
      const pct = budget ? Math.round((usd / budget) * 100) : 0;
      return {
        icon: "budget",
        tone: n.level === "over" ? "bad" : "warn",
        body:
          n.level === "over" ? (
            <>
              This month’s storage estimate is <b className="font-semibold">over your budget</b>
            </>
          ) : (
            <>
              This month’s storage estimate is <b className="font-semibold">near your budget</b>
            </>
          ),
        sub: `About ${money(usd)} of ${money(budget)} · ${pct}%`,
        href: "/cost",
      };
    }
    case "big_delete":
      return {
        icon: "pause-shield",
        tone: "warn",
        body: (
          <>
            <b className="font-semibold">{n.actor ?? "Someone"}</b> tried to delete {(n.files ?? 0).toLocaleString("en-GB")} files from {target}
          </>
        ),
        sub: `${formatBytes(n.bytes ?? 0)}. Drey paused it until they type the confirmation.`,
        href: "/activity",
      };
    case "guard": {
      const files = `${(n.files ?? 0).toLocaleString("en-GB")} ${n.files === 1 ? "file" : "files"}`;
      if (n.kind === "upload_limit") {
        return {
          avatar: n.actor ?? undefined,
          icon: "pause-shield",
          tone: "warn",
          body: (
            <>
              <b className="font-semibold">{n.actor}</b> reached the {n.limitGb?.toLocaleString("en-GB")} GB monthly upload limit for guests
            </>
          ),
          sub: "Raise or turn off the limit in Settings › Protection.",
          href: "/settings/protection#guests",
        };
      }
      if (n.kind === "delete_approved" || n.kind === "delete_declined") {
        const ok = n.kind === "delete_approved";
        const restored = n.restored ?? 0;
        return {
          icon: ok ? "trash" : "shield-check",
          tone: ok ? "muted" : undefined,
          body: ok ? (
            <>
              The owner let your deletion go ahead: {files} from <b className="font-semibold">{n.place}</b>
            </>
          ) : restored ? (
            <>
              The owner stopped your deletion from <b className="font-semibold">{n.place}</b> and brought back {restored.toLocaleString("en-GB")} {restored === 1 ? "file" : "files"}
            </>
          ) : (
            <>
              The owner kept the {files} you asked to delete from <b className="font-semibold">{n.place}</b>
            </>
          ),
          href: "/shared",
        };
      }
      const name = <b className="font-semibold">{n.name}</b>;
      const where = PLACE_WORDS[n.place ?? ""] ?? "Archive";
      if (n.kind === "move_request") {
        return {
          avatar: n.actor ?? undefined,
          icon: n.moveKind === "bring_back" ? "restore" : "archive",
          tone: "warn",
          body:
            n.moveKind === "bring_back" ? (
              <>
                <b className="font-semibold">{n.actor}</b> asks you to bring back {name}
              </>
            ) : (
              <>
                <b className="font-semibold">{n.actor}</b> asks you to move {name} to {where}
              </>
            ),
          sub: `${files}${n.usd ? ` · about ${money(Math.abs(n.usd))}${n.moveKind === "bring_back" ? "" : n.usd < 0 ? " a month less" : " a month more"}` : ""}. Waiting for your OK.`,
          href: "/moves",
        };
      }
      if (n.kind === "move_approved" || n.kind === "move_declined") {
        const ok = n.kind === "move_approved";
        return {
          icon: ok ? (n.moveKind === "bring_back" ? "restore" : "archive") : "shield-check",
          tone: ok ? undefined : "muted",
          body: ok ? (
            n.moveKind === "bring_back" ? (
              <>The owner is bringing back {name}</>
            ) : (
              <>
                The owner moved {name} to {where}
              </>
            )
          ) : n.moveKind === "bring_back" ? (
            <>The owner said no to bringing back {name} for now</>
          ) : (
            <>The owner kept {name} where it is</>
          ),
          sub: ok && n.readyBy ? `Ready by ${formatWhen(n.readyBy, { style: "sentence" })}.` : undefined,
          href: "/shared",
        };
      }
      if (n.kind === "link_paused") {
        return {
          icon: "pause-shield",
          tone: "warn",
          body: (
            <>
              Downloads over {n.limitGb?.toLocaleString("en-GB")} GB from your link to {target} are paused
            </>
          ),
          sub: "This month’s estimate is over your budget. People can still see what’s shared.",
          href: "/settings/protection#guards",
        };
      }
      const early = n.early ?? 0;
      return {
        avatar: n.actor ?? undefined,
        icon: "pause-shield",
        tone: "warn",
        body: early ? (
          <>
            <b className="font-semibold">{n.actor}</b> is deleting {files} from <b className="font-semibold">{n.place}</b>. Drey paused it after the first {early.toLocaleString("en-GB")}.
          </>
        ) : (
          <>
            <b className="font-semibold">{n.actor}</b> wants to delete {files} from <b className="font-semibold">{n.place}</b>. Drey paused it for you.
          </>
        ),
        sub: early ? `Those ${early.toLocaleString("en-GB")} are in Recently deleted. The rest wait until you choose.` : "Nothing is deleted until you choose.",
        href: `/paused/${n.pausedId}`,
      };
    }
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

function RequestState({ status }: { status: NotificationItem["status"] }) {
  if (status === "approved")
    return (
      <Badge tone="ok" icon="check">
        You said yes
      </Badge>
    );
  if (status === "declined") return <Badge>You said no</Badge>;
  if (status === "gone") return <Badge>No longer waiting</Badge>;
  return null;
}

function Row({
  n,
  today,
  primary,
  onOpen,
  onExtended,
  onAnswered,
}: {
  n: NotificationItem;
  today: boolean;
  primary: boolean;
  onOpen: () => void;
  onExtended: (endsAt: number) => void;
  onAnswered: (outcome: RequestOutcome) => void;
}) {
  const { money } = useCurrency();
  const d = describe(n, money);
  const unread = !n.readAt;
  const canExtend = n.type === "share_ending" && n.audience === "owner" && !!n.shareId && (n.endsAt ?? 0) > Date.now();
  const asking = n.type === "access_request" && n.status === "open" && !!n.requestId;
  return (
    <li data-id={n.id} className={cn("relative flex items-start gap-3 border-t border-line px-4 py-3 transition-colors duration-(--duration-quick) ease-drey first:border-t-0", unread ? "bg-selected" : "hover:bg-sunken")}>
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
        {asking && (
          <div className="relative z-10">
            <RequestActions
              request={{ id: n.requestId!, name: n.name ?? "Someone", targetName: n.targetName ?? "", targetType: n.targetType ?? "folder", guest: n.guest }}
              primary={primary}
              onDone={onAnswered}
            />
          </div>
        )}
        {n.type === "access_request" && !asking && (
          <div className="mt-2">
            <RequestState status={n.status} />
          </div>
        )}
      </div>
      {unread && <span aria-hidden="true" className="mt-2 size-2 shrink-0 rounded-full bg-action" />}
    </li>
  );
}

// A merged upload burst comes back under a new id, so drop the older copy.
function supersedes(a: NotificationItem, b: NotificationItem) {
  if (a.type === "album_add" && b.type === "album_add") return !b.readAt && a.eventId === b.eventId;
  if (a.type !== "upload" || b.type !== "upload" || b.readAt) return false;
  if (a.batch || b.batch) return a.batch === b.batch;
  return a.shareId === b.shareId && (a.actor ?? null) === (b.actor ?? null);
}

export function NotificationList({ compact = false, onNavigate }: { compact?: boolean; onNavigate?: () => void }) {
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const [error, setError] = useState("");
  const [more, setMore] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [announce, setAnnounce] = useState("");
  const unread = useUnread();
  const seen = useRef(unread);
  const listRef = useRef<HTMLDivElement>(null);
  const animated = useRef(false);
  const itemsRef = useRef<NotificationItem[] | null>(null);
  const fresh = useRef<Set<number>>(new Set());
  const fetching = useRef(false);
  const limit = compact ? 20 : 30;

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const load = useCallback(() => {
    setError("");
    api<ListResponse>(`/notifications?limit=${limit}`).then(
      (r) => {
        setItems(r.notifications);
        setUnread(r.unread);
        setRequests(r.requests);
        seen.current = r.unread;
        setMore(r.notifications.length < limit ? "done" : "idle");
      },
      (e) => setError(errorText(e)),
    );
  }, [limit]);

  const fetchNewer = useCallback(async () => {
    const current = itemsRef.current;
    if (!current || fetching.current) return;
    fetching.current = true;
    try {
      const top = current[0]?.id;
      const r = await api<ListResponse>(`/notifications?limit=50${top ? `&after=${top}` : ""}`);
      setUnread(r.unread);
      setRequests(r.requests);
      seen.current = r.unread;
      const added = r.notifications.filter((n) => !itemsRef.current?.some((x) => x.id === n.id));
      if (!added.length) return;
      for (const n of added) fresh.current.add(n.id);
      setItems((prev) => {
        const next = [...added, ...(prev ?? []).filter((x) => !added.some((n) => supersedes(n, x)))];
        itemsRef.current = next;
        return next;
      });
      setAnnounce(added.length === 1 ? "1 new notification" : `${added.length} new notifications`);
    } catch {
    } finally {
      fetching.current = false;
    }
  }, []);

  useEffect(load, [load]);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void fetchNewer();
    };
    const timer = setInterval(tick, LIVE_MS);
    return () => clearInterval(timer);
  }, [fetchNewer]);

  useEffect(() => {
    if (unread > seen.current) void fetchNewer();
    seen.current = unread;
  }, [unread, fetchNewer]);

  useEffect(() => {
    if (!items?.length || animated.current || !listRef.current) return;
    animated.current = true;
    fresh.current.clear();
    const t = riseIn(listRef.current.querySelectorAll("li"), { max: 8 });
    return () => void t?.progress(1).kill();
  }, [items]);

  useLayoutEffect(() => {
    if (!fresh.current.size || !listRef.current || !animated.current) return;
    const rows = [...listRef.current.querySelectorAll<HTMLElement>("li[data-id]")].filter((el) => fresh.current.has(Number(el.dataset.id)));
    fresh.current.clear();
    const t = riseIn(rows, { y: -10 });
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

  function markRead(n: NotificationItem) {
    if (n.readAt) return;
    seen.current = Math.max(0, seen.current - 1);
    void markNotificationRead(n.id);
  }

  function open(n: NotificationItem) {
    if (!n.readAt) setItems((prev) => prev?.map((x) => (x.id === n.id ? { ...x, readAt: Date.now() } : x)) ?? prev);
    markRead(n);
    onNavigate?.();
  }

  function extended(n: NotificationItem, endsAt: number) {
    setItems((prev) => prev?.map((x) => (x.id === n.id ? { ...x, endsAt, readAt: x.readAt ?? Date.now() } : x)) ?? prev);
    markRead(n);
  }

  function answered(n: NotificationItem, outcome: RequestOutcome) {
    setItems((prev) => prev?.map((x) => (x.requestId === n.requestId && x.type === "access_request" ? { ...x, status: outcome, readAt: x.readAt ?? Date.now() } : x)) ?? prev);
    if (!n.readAt) seen.current = Math.max(0, seen.current - 1);
    void refreshUnread();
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
  if (!items) return <ListSkeleton rows={compact ? 4 : 6} lines={3} heading label="Loading notifications" />;

  const live = (
    <p aria-live="polite" className="sr-only">
      {announce}
    </p>
  );

  if (!items.length) {
    return (
      <>
        {live}
        <EmptyState
          pose="sleeping"
          size="compact"
          bare={compact}
          title="You’re all caught up"
          description="When someone adds files, asks for access, or a share is about to end, you’ll see it here."
          drawKey="notifications"
        />
      </>
    );
  }

  const today = items.filter((n) => calendarDayOffset(n.createdAt) === 0);
  const earlier = items.filter((n) => calendarDayOffset(n.createdAt) !== 0);
  const groups = [
    { label: "Today", list: today, today: true },
    { label: "Earlier", list: earlier, today: false },
  ].filter((g) => g.list.length);
  const firstAsk = items.find((n) => n.type === "access_request" && n.status === "open")?.id;

  return (
    <div ref={listRef}>
      {live}
      {groups.map((g) => (
        <section key={g.label} aria-label={g.label}>
          <SectionTitle className="px-4 pt-3 pb-1.5">{g.label}</SectionTitle>
          <ul className="m-0 list-none p-0">
            {g.list.map((n) => (
              <Row
                key={n.id}
                n={n}
                today={g.today}
                primary={n.id === firstAsk}
                onOpen={() => open(n)}
                onExtended={(endsAt) => extended(n, endsAt)}
                onAnswered={(outcome) => answered(n, outcome)}
              />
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
