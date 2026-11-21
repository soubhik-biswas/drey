"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatDateTime, formatDay, formatRelative, formatShortDate, ROLE_LABEL } from "@/client/format";
import {
  Avatar,
  Badge,
  Banner,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Icon,
  InlinePanel,
  PageHeader,
  Progress,
  Select,
  SkeletonRows,
  cn,
  toast,
} from "@/components/ui";
import { AccessTabs } from "@/components/access/AccessTabs";

type Item = {
  id: string;
  kind: "person" | "link" | "token";
  name: string;
  email: string | null;
  targetName: string;
  bucketName: string | null;
  role: string;
  status: "active" | "pending" | "ending" | "paused";
  createdAt: number;
  endsAt: number | null;
  lastUsedAt: number | null;
  unused: boolean;
  reviewed: boolean;
  url: string | null;
};

type Review = { items: Item[]; reviewed: number; total: number; settings: { everyDays: number; doneAt: number | null; dueAt: number | null; due: boolean } };

const EVERY: { value: number; label: string }[] = [
  { value: 30, label: "Every month" },
  { value: 60, label: "Every two months" },
  { value: 90, label: "Every three months" },
  { value: 180, label: "Every six months" },
  { value: 365, label: "Once a year" },
  { value: 0, label: "Never remind me" },
];

function everyText(days: number) {
  return (
    EVERY.find((e) => e.value === days)
      ?.label.replace(/^Every/, "every")
      .replace(/^Once/, "once") ?? `every ${days} days`
  );
}

function usedText(i: Item) {
  if (!i.lastUsedAt) return `Never used since ${formatShortDate(i.createdAt)}`;
  return i.unused ? `Not used since ${formatShortDate(i.lastUsedAt)}` : `Last used ${formatRelative(i.lastUsedAt)}`;
}

function Who({ item }: { item: Item }) {
  if (item.kind === "person") return <Avatar name={item.name} seed={item.email ?? item.name} size="md" decorative />;
  return (
    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-sunken text-muted">
      <Icon name={item.kind === "link" ? "link" : "token"} size={18} />
    </span>
  );
}

function ItemCard({ item, busy, onKeep, onEnd, onResume }: { item: Item; busy: string; onKeep: () => void; onEnd: () => void; onResume: () => void }) {
  const kindLabel = item.kind === "link" ? "Public link" : item.kind === "token" ? "API token" : item.name;
  return (
    <Card
      as="li"
      padding="sm"
      className={cn("flex items-center gap-3 transition-opacity duration-(--duration-base) ease-drey max-sm:flex-wrap", item.reviewed && "opacity-70")}
    >
      <Who item={item} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-1.5 text-body text-ink">
          <span className="font-semibold">{item.kind === "token" ? item.name : kindLabel}</span>
          <span className="text-muted">·</span>
          <span className="ellipsis">{item.targetName}</span>
          <span className="text-muted">·</span>
          <span>{ROLE_LABEL[item.role] ?? item.role}</span>
          {item.kind === "token" && <Badge>API token</Badge>}
          {item.status === "pending" && <Badge tone="warn">Invite pending</Badge>}
          {item.status === "paused" && (
            <Badge tone="warn" icon="pause">
              Paused
            </Badge>
          )}
          {item.reviewed && (
            <Badge tone="ok" icon="check">
              Kept
            </Badge>
          )}
        </p>
        <p className={cn("mt-0.5 text-small", item.unused ? "text-warn" : "text-muted")} title={item.lastUsedAt ? formatDateTime(item.lastUsedAt) : undefined}>
          {item.unused && <Icon name="warning" size={14} className="mr-1 inline align-[-2px]" />}
          {usedText(item)}
          {item.endsAt ? ` · ends ${formatShortDate(item.endsAt)}` : " · no end date"}
          {item.email && item.kind === "person" ? ` · ${item.email}` : ""}
        </p>
      </div>
      <div className="flex shrink-0 gap-2 max-sm:w-full max-sm:justify-end">
        {item.status === "paused" && (
          <Button size="sm" type="button" loading={busy === `resume:${item.id}`} onClick={onResume}>
            Resume
          </Button>
        )}
        {!item.reviewed && (
          <Button size="sm" type="button" loading={busy === `keep:${item.id}`} onClick={onKeep}>
            Keep
          </Button>
        )}
        <Button size="sm" type="button" loading={busy === `end:${item.id}`} onClick={onEnd}>
          End now
        </Button>
      </div>
    </Card>
  );
}

export default function AccessReviewPage() {
  const [data, setData] = useState<Review | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [actionError, setActionError] = useState<{ text: string; retry: () => void } | null>(null);
  const [confirmUnused, setConfirmUnused] = useState(false);
  const [version, setVersion] = useState(0);

  const load = () => {
    setError("");
    return api<Review>("/access/review").then(setData, (e) => setError(errorText(e)));
  };
  useEffect(() => {
    void load();
  }, []);

  const run = async (key: string, fn: () => Promise<Review | void>, done?: string) => {
    setBusy(key);
    setActionError(null);
    try {
      const r = await fn();
      if (r) setData(r);
      else await load();
      setVersion((v) => v + 1);
      if (done) toast.ok(done);
    } catch (err) {
      setActionError({ text: errorText(err), retry: () => void run(key, fn, done) });
    } finally {
      setBusy("");
    }
  };

  const keep = (i: Item) => run(`keep:${i.id}`, () => api<Review>("/access/review/keep", { body: { item: i.id } }));
  const end = (i: Item) =>
    run(
      `end:${i.id}`,
      () => api<Review>("/access/review/end", { body: { item: i.id } }),
      i.kind === "token" ? `Ended the token “${i.name}”` : `Ended access to ${i.targetName}`,
    );
  const resume = (i: Item) => run(`resume:${i.id}`, async () => void (await api(`/access/links/${i.id.split(":")[1]}/resume`, { body: {} })), "Link resumed");
  const done = () => run("done", () => api<Review>("/access/review/done", { body: {} }), "Review done. Thanks for checking.");
  const endUnused = () =>
    run("unused", async () => {
      const r = await api<Review & { ended: number }>("/access/review/end-unused", { body: {} });
      setConfirmUnused(false);
      toast.ok(r.ended === 1 ? "Ended 1 unused share" : `Ended ${r.ended} unused shares`);
      return r;
    });
  const setEvery = (days: number) =>
    run("every", async () => {
      const r = await api<{ settings: Review["settings"] }>("/access/review/settings", { method: "PATCH", body: { everyDays: days } });
      setData((d) => (d ? { ...d, settings: r.settings } : d));
    });

  const s = data?.settings;
  const unused = data?.items.filter((i) => i.unused && !i.reviewed) ?? [];
  const percent = data && data.total ? Math.round((data.reviewed / data.total) * 100) : 0;

  return (
    <div className="flex max-w-[880px] flex-col gap-5">
      <PageHeader
        title="Review who has access"
        description={`A quick check ${s ? everyText(s.everyDays || 90) : "every three months"}. Ending a share never deletes files.`}
        actions={
          data?.items.length ? (
            <Button type="button" variant="primary" icon="check" className="max-md:hidden" loading={busy === "done"} onClick={() => void done()}>
              Done reviewing
            </Button>
          ) : undefined
        }
      />
      <AccessTabs version={version} />
      {error && (
        <Banner
          tone="bad"
          action={
            <Button size="sm" type="button" icon="refresh" onClick={() => void load()}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}
      {s?.due && data && data.items.length > 0 && (
        <Banner tone="info" title="Time for a review">
          {s.doneAt ? `Your last review was on ${formatDay(s.doneAt)}.` : "You haven’t reviewed access yet."} Keep what’s still needed and end the rest.
        </Banner>
      )}
      {actionError && (
        <Banner
          tone="bad"
          title="That didn’t work"
          action={
            <Button size="sm" type="button" icon="refresh" onClick={actionError.retry}>
              Try again
            </Button>
          }
          onDismiss={() => setActionError(null)}
        >
          {actionError.text}
        </Banner>
      )}
      {!data && !error && <SkeletonRows rows={4} label="Loading who has access" />}
      {data && !data.items.length && (
        <EmptyState
          pose="guarding"
          title="Only you have access"
          description="Nobody else can reach your files right now: no people, links or API tokens."
          drawKey="access-review-empty"
        />
      )}
      {data && data.items.length > 0 && (
        <>
          <div className="flex flex-col gap-2">
            <p className="flex items-center justify-between text-small text-muted" aria-live="polite">
              <span>
                <span className="font-semibold text-ink">{data.reviewed}</span> of {data.total} reviewed
              </span>
              {unused.length > 0 && !confirmUnused && (
                <Button size="sm" type="button" variant="ghost" onClick={() => setConfirmUnused(true)}>
                  End all unused ({unused.length})
                </Button>
              )}
            </p>
            <Progress value={percent} tone={percent === 100 ? "ok" : "action"} label="Review progress" />
          </div>
          {confirmUnused && (
            <InlinePanel
              tone="bad"
              title={`End ${unused.length} unused ${unused.length === 1 ? "share" : "shares"}?`}
              description="These haven’t been used in three months, or never since they were made two weeks ago or more. People and links lose access straight away; files stay where they are."
              onClose={() => setConfirmUnused(false)}
              footer={
                <>
                  <Button size="sm" type="button" variant="ghost" onClick={() => setConfirmUnused(false)}>
                    Cancel
                  </Button>
                  <Button size="sm" type="button" variant="danger" loading={busy === "unused"} onClick={() => void endUnused()}>
                    End {unused.length}
                  </Button>
                </>
              }
            >
              <ul className="flex flex-col gap-1 text-small text-ink">
                {unused.slice(0, 8).map((i) => (
                  <li key={i.id} className="ellipsis">
                    {i.kind === "person" ? i.name : i.kind === "link" ? "Public link" : i.name} · {i.targetName}
                  </li>
                ))}
                {unused.length > 8 && <li className="text-muted">and {unused.length - 8} more</li>}
              </ul>
            </InlinePanel>
          )}
          <ul className="flex flex-col gap-2" aria-label="Who has access">
            {data.items.map((i) => (
              <ItemCard key={i.id} item={i} busy={busy} onKeep={() => void keep(i)} onEnd={() => void end(i)} onResume={() => void resume(i)} />
            ))}
          </ul>
          <div className="sticky bottom-[calc(var(--bottombar-height)+var(--safe-bottom)+12px)] z-10 md:hidden">
            <Button type="button" variant="primary" size="lg" block icon="check" loading={busy === "done"} onClick={() => void done()}>
              Done reviewing
            </Button>
          </div>
        </>
      )}
      {s && (
        <Card padding="md">
          <CardHeader title="Reminders" description="Drey reminds you here and on Sharing, and by email when email is set up." />
          <div className="mt-4 flex flex-wrap items-end gap-4">
            <Field label="Remind me to review">
              <Select value={String(s.everyDays)} disabled={busy === "every"} onChange={(e) => void setEvery(Number(e.target.value))}>
                {EVERY.map((e) => (
                  <option key={e.value} value={e.value}>
                    {e.label}
                  </option>
                ))}
              </Select>
            </Field>
            <p className="pb-2.5 text-small text-muted">
              {s.dueAt ? (s.due ? "A review is due now." : `Next review: ${formatDay(s.dueAt, { relative: true })}.`) : "No reminders."}
            </p>
          </div>
        </Card>
      )}
    </div>
  );
}
