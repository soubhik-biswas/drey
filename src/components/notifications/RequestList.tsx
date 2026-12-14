"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatDateTime, formatWhen } from "@/client/format";
import { riseIn } from "@/client/motion";
import { Avatar, Badge, Banner, Button, EmptyState, ListSkeleton } from "@/components/ui";
import { RequestActions, type RequestOutcome } from "./RequestActions";
import { refreshUnread, setRequests } from "./store";

type AccessRequest = {
  id: number;
  bucketName: string;
  target: string;
  targetType: "bucket" | "folder" | "file";
  targetName: string;
  name: string;
  email: string;
  message: string | null;
  status: "open" | "approved" | "declined";
  guest: boolean;
  viaLink: boolean;
  createdAt: number;
};

const POLL_MS = 20_000;

export function RequestList({ compact = false, onNavigate }: { compact?: boolean; onNavigate?: () => void }) {
  const [items, setItems] = useState<AccessRequest[] | null>(null);
  const [answered, setAnswered] = useState<Record<number, RequestOutcome>>({});
  const [error, setError] = useState("");
  const [announce, setAnnounce] = useState("");
  const known = useRef<Set<number> | null>(null);
  const fresh = useRef<Set<number>>(new Set());
  const listRef = useRef<HTMLUListElement>(null);
  const answeredIds = useRef<Set<number>>(new Set());

  const load = useCallback(() => {
    return api<{ requests: AccessRequest[] }>("/access/requests").then(
      (r) => {
        const open = r.requests.filter((x) => x.status === "open");
        setError("");
        setRequests(open.length);
        if (known.current) {
          const added = open.filter((x) => !known.current!.has(x.id));
          for (const x of added) fresh.current.add(x.id);
          if (added.length) setAnnounce(added.length === 1 ? `New request from ${added[0].name}` : `${added.length} new requests`);
        }
        known.current = new Set(open.map((x) => x.id));
        setItems((prev) => {
          const kept = (prev ?? []).filter((x) => !open.some((o) => o.id === x.id) && answeredIds.current.has(x.id));
          return [...open, ...kept].sort((a, b) => b.createdAt - a.createdAt);
        });
      },
      (e) => setError(errorText(e)),
    );
  }, []);

  useEffect(() => {
    void load();
    const tick = () => {
      if (document.visibilityState === "visible") void load();
    };
    const timer = setInterval(tick, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  useLayoutEffect(() => {
    if (!fresh.current.size || !listRef.current) return;
    const rows = [...listRef.current.querySelectorAll<HTMLElement>("li[data-id]")].filter((el) => fresh.current.has(Number(el.dataset.id)));
    fresh.current.clear();
    const t = riseIn(rows, { y: -10 });
    return () => void t?.progress(1).kill();
  }, [items]);

  function done(r: AccessRequest, outcome: RequestOutcome) {
    answeredIds.current.add(r.id);
    setAnswered((prev) => ({ ...prev, [r.id]: outcome }));
    void refreshUnread();
  }

  if (error && !items) {
    return (
      <div className={compact ? "p-4" : ""}>
        <Banner
          tone="bad"
          title="Couldn’t load requests"
          action={
            <Button size="sm" type="button" icon="refresh" onClick={() => void load()}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      </div>
    );
  }
  if (!items) return <ListSkeleton rows={compact ? 3 : 4} lines={3} label="Loading requests" />;

  const firstOpen = items.find((x) => !answered[x.id]);

  return (
    <div>
      <p aria-live="polite" className="sr-only">
        {announce}
      </p>
      {!items.length ? (
        <EmptyState
          pose="sleeping"
          size="compact"
          bare={compact}
          title="No one is waiting"
          description="When someone asks to see a folder or file, you can say yes or no right here."
          drawKey="notification-requests"
        />
      ) : (
        <ul ref={listRef} className="m-0 list-none p-0">
          {items.map((r) => {
            const outcome = answered[r.id];
            return (
              <li key={r.id} data-id={r.id} className="flex items-start gap-3 border-t border-line px-4 py-3 first:border-t-0">
                <Avatar name={r.name} seed={r.email} size="md" decorative />
                <div className="min-w-0 flex-1 text-body text-ink">
                  <p>
                    <b className="font-semibold">{r.name}</b> asked for access to <b className="font-semibold">{r.targetName}</b>
                  </p>
                  <p className="mt-0.5 text-small break-words text-muted">{r.email}</p>
                  {r.message && <p className="mt-1.5 rounded-md bg-sunken px-3 py-2 text-small text-ink">“{r.message}”</p>}
                  <p className="mt-0.5 text-caption font-normal text-muted" title={formatDateTime(r.createdAt)}>
                    {formatWhen(r.createdAt)}
                  </p>
                  {outcome ? (
                    <div className="mt-2">
                      <Badge tone={outcome === "approved" ? "ok" : "neutral"} icon={outcome === "approved" ? "check" : undefined}>
                        {outcome === "approved" ? "You said yes" : "You said no"}
                      </Badge>
                    </div>
                  ) : (
                    <RequestActions request={r} primary={r.id === firstOpen?.id} onDone={(o) => done(r, o)} />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex justify-center border-t border-line px-4 py-2">
        <Link href="/access/requests" onClick={onNavigate} className="hit-area inline-flex min-h-9 items-center rounded-sm px-2 text-small font-semibold">
          See answered requests
        </Link>
      </div>
    </div>
  );
}
