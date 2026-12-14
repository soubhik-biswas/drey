"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { useCurrency } from "@/client/currency";
import { fileHref, folderHref, formatBytes, formatDay, formatWhen } from "@/client/format";
import { Badge, Banner, Button, Card, CardHeader, FileIcon, Icon, LoadingRegion, Skeleton, StatusMark, cn, fileKind, toast } from "@/components/ui";
import { pausedSub, pausedSummary, type PausedDeleteItem } from "@/components/cost/PausedDelete";
import { RuleProgressText, ruleWords, type Rule, type RuleProgress } from "./RuleView";
import { PLACE_NAME, placeLabel, type ComingBack, type Place } from "./words";
import { refreshWaiting } from "./waiting-store";

export type MoveRequest = {
  id: number;
  bucketId: number;
  bucketName?: string;
  key: string;
  name: string;
  folder: boolean;
  kind: "bring_back" | "change";
  place: Place | null;
  actor: string;
  files: number;
  bytes: number;
  usd: number;
  note: string | null;
  createdAt: number;
  state: "waiting" | "approved" | "declined" | "cancelled";
  decidedAt: number | null;
  decidedBy: string | null;
  result: Record<string, unknown> | null;
};

type Pending = {
  rules: (Rule & RuleProgress & { bucketName: string })[];
  bringBacks: (ComingBack & { bucketId: number; bucketName: string })[];
  waiting: PausedDeleteItem[];
  moves?: MoveRequest[];
};

const plural = (n: number, word: string) => `${n.toLocaleString("en-GB")} ${word}${n === 1 ? "" : "s"}`;

function MoveRow({ move, onDone }: { move: MoveRequest; onDone: () => void }) {
  const { money } = useCurrency();
  const [busy, setBusy] = useState<"approve" | "decline" | null>(null);
  const [error, setError] = useState("");
  const title = move.kind === "bring_back" ? `Bring back ${move.name}` : `${move.name} → ${PLACE_NAME[move.place ?? "archive"]}`;
  const cost =
    move.kind === "bring_back"
      ? move.usd > 0
        ? `about ${money(move.usd)} to bring back`
        : "free to bring back at this speed"
      : move.usd < 0
        ? `about ${money(-move.usd)} a month less`
        : move.usd > 0
          ? `about ${money(move.usd)} a month more`
          : null;
  const facts = [plural(move.files, "file"), formatBytes(move.bytes), cost].filter(Boolean).join(" · ");

  async function decide(kind: "approve" | "decline") {
    setBusy(kind);
    setError("");
    try {
      const r = await api<{ item: MoveRequest }>(`/move-requests/${move.id}/${kind}`, { body: {} });
      const first = move.actor.split(/\s+/)[0] || move.actor;
      if (kind === "approve") {
        const readyBy = typeof r.item.result?.readyBy === "number" ? r.item.result.readyBy : null;
        toast.ok(move.kind === "bring_back" ? `Bringing back ${move.name}` : `Moved ${move.name} to ${PLACE_NAME[move.place ?? "archive"]}`, {
          description: readyBy ? `Ready by ${formatWhen(readyBy, { style: "sentence" })}. ${first} gets a notification.` : `${first} gets a notification.`,
        });
      } else toast.ok(`Said no to ${first}`, { description: "Nothing moved." });
      onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-2 border-t border-line py-3 first:border-t-0">
      <FileIcon kind={move.folder ? "folder" : fileKind(move.name)} size="sm" />
      <span className="min-w-0 flex-1 basis-60">
        {move.bucketName ? (
          <Link href={move.folder ? folderHref(move.bucketName, move.key) : fileHref(move.bucketName, move.key)} className="block ellipsis font-semibold text-ink no-underline hover:underline" title={move.key}>
            {title}
          </Link>
        ) : (
          <span className="block ellipsis font-semibold text-ink">{title}</span>
        )}
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-muted">
          <Badge tone="warn" icon="hourglass">
            Waiting for your OK
          </Badge>
          <span className="tnum">
            {move.actor} asked {formatWhen(move.createdAt, { style: "sentence" })} · {facts}
          </span>
        </span>
        {move.note && <span className="mt-1 block text-small text-ink">“{move.note}”</span>}
        {error && (
          <span role="alert" className="mt-1 flex items-start gap-1.5 text-small text-bad">
            <Icon name="error" size={16} className="mt-px shrink-0" />
            {error}
          </span>
        )}
      </span>
      <span className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="ghost" loading={busy === "decline"} disabled={!!busy} onClick={() => void decide("decline")} aria-label={`Cancel: say no to ${title}`}>
          Cancel
        </Button>
        <Button type="button" size="sm" icon={move.kind === "bring_back" ? "restore" : "archive"} loading={busy === "approve"} disabled={!!busy} onClick={() => void decide("approve")}>
          {error && busy === null ? "Try again" : move.kind === "bring_back" ? "Bring it back" : "Move it"}
        </Button>
      </span>
    </li>
  );
}

function RuleRow({ rule, onRemoved }: { rule: Pending["rules"][number]; onRemoved: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function remove() {
    setBusy(true);
    setError("");
    try {
      await api("/storage/rule", { method: "DELETE", body: { bucket: rule.bucketId, key: rule.prefix } });
      toast.ok(`Rule removed from ${rule.name}`, { description: "Files already moved stay where they are." });
      onRemoved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-2 border-t border-line py-3 first:border-t-0">
      <FileIcon kind="folder" size="sm" />
      <span className="min-w-0 flex-1 basis-60">
        <Link href={folderHref(rule.bucketName, rule.prefix)} className="font-semibold text-ink no-underline hover:underline">
          {rule.name} → {PLACE_NAME[rule.place]}
        </Link>
        <span className="block text-small text-muted">{ruleWords(rule.name, rule.place, rule.days)}</span>
        <RuleProgressText rule={rule} />
        {error && <span className="mt-1 block text-small text-bad">{error}</span>}
      </span>
      {confirm ? (
        <span className="flex flex-wrap items-center gap-2 motion-safe:animate-rise-in">
          <Button type="button" size="sm" variant="ghost" onClick={() => setConfirm(false)}>
            Keep it
          </Button>
          <Button type="button" size="sm" icon="close" loading={busy} onClick={() => void remove()}>
            {error ? "Try again" : "Remove rule"}
          </Button>
        </span>
      ) : (
        <Button type="button" size="sm" onClick={() => setConfirm(true)} aria-label={`Stop these moves in ${rule.name}`}>
          Stop these moves
        </Button>
      )}
    </li>
  );
}

function BringBackRow({ b }: { b: Pending["bringBacks"][number] }) {
  const place = placeLabel(b.place);
  const back = b.state === "restored";
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-1 border-t border-line py-3 first:border-t-0">
      <FileIcon kind={fileKind(b.name)} size="sm" />
      <span className="min-w-0 flex-1 basis-60">
        <Link href={fileHref(b.bucketName, b.key)} className="block ellipsis font-semibold text-ink no-underline hover:underline" title={b.key}>
          {b.name} ← {place}
        </Link>
        <span className="block text-small text-muted">
          {back
            ? b.expiresAt
              ? `Back. Open it until ${formatWhen(b.expiresAt, { style: "sentence" })}, then it goes back to ${place}.`
              : `Back. It goes back to ${place} after ${plural(b.days, "day")}.`
            : `Coming back. Ready by ${formatWhen(b.readyBy, { style: "sentence" })}, out for ${plural(b.days, "day")}.`}
        </span>
      </span>
      {(b.place === "archive" || b.place === "freeze") && <StatusMark state={b.place} />}
    </li>
  );
}

function usePending() {
  const [data, setData] = useState<Pending | null>(null);
  const [error, setError] = useState("");
  const load = () => {
    setError("");
    api<Pending>("/storage/pending").then(setData, (err) => setError(errorText(err)));
  };
  useEffect(load, []);
  return { data, error, load };
}

type Line = { id: string; icon: "folder" | "pause-shield" | "restore" | "archive"; title: string; sub: string; warn?: boolean };

function summaryLines(data: Pending): Line[] {
  const lines: Line[] = [];
  for (const m of data.moves ?? [])
    lines.push({
      id: `m${m.id}`,
      icon: m.kind === "bring_back" ? "restore" : "archive",
      title: m.kind === "bring_back" ? `Bring back ${m.name}` : `${m.name} → ${PLACE_NAME[m.place ?? "archive"]}`,
      sub: `Waiting for your OK · ${m.actor} asked ${formatWhen(m.createdAt, { style: "sentence" })}`,
      warn: true,
    });
  for (const w of data.waiting) lines.push({ id: `w${w.id}`, icon: "pause-shield", title: pausedSummary(w), sub: `Waiting for your OK since ${formatDay(w.createdAt)}`, warn: true });
  for (const r of data.rules) lines.push({ id: `r${r.bucketId}:${r.prefix}`, icon: "folder", title: `${r.name} → ${PLACE_NAME[r.place]}`, sub: ruleWords(r.name, r.place, r.days) });
  for (const b of data.bringBacks)
    lines.push({
      id: `b${b.bucketId}:${b.key}`,
      icon: "restore",
      title: `${b.name} ← ${placeLabel(b.place)}`,
      sub: b.state === "restored" ? "Back now" : `Coming back · ready by ${formatWhen(b.readyBy, { style: "sentence" })}`,
    });
  return lines;
}

export function PendingMovesSummary() {
  const { data, error, load } = usePending();
  const lines = data ? summaryLines(data) : [];
  const shown = lines.slice(0, 3);
  return (
    <Card as="section" padding="md" id="pending-moves">
      <CardHeader
        title="Pending moves"
        description="Moves waiting for your OK, files moving to Archive or Deep freeze, and files on their way back."
        actions={
          <Button size="sm" href="/moves" icon="hourglass">
            See pending moves
          </Button>
        }
      />
      {error ? (
        <Banner
          tone="bad"
          action={
            <Button type="button" size="sm" icon="refresh" onClick={load}>
              Try again
            </Button>
          }
        >
          Couldn’t load pending moves. {error}
        </Banner>
      ) : !data ? (
        <LoadingRegion label="Loading pending moves" className="flex flex-col gap-2">
          <Skeleton className="h-10 w-full rounded-md" />
          <Skeleton className="h-10 w-full rounded-md" />
        </LoadingRegion>
      ) : !lines.length ? (
        <p className="rounded-md bg-sunken px-4 py-3 text-small text-muted">Nothing is moving right now.</p>
      ) : (
        <>
          <ul aria-label="Pending moves">
            {shown.map((l) => (
              <li key={l.id} className="flex items-start gap-3 border-t border-line py-2.5 first:border-t-0">
                <Icon name={l.icon} size={18} className={l.warn ? "mt-0.5 text-warn" : "mt-0.5 text-muted"} />
                <span className="min-w-0 flex-1">
                  <span className="block ellipsis font-semibold text-ink">{l.title}</span>
                  <span className="block text-small text-muted">{l.sub}</span>
                </span>
              </li>
            ))}
          </ul>
          {lines.length > shown.length && <p className="mt-1 text-small text-muted">and {plural(lines.length - shown.length, "more")}</p>}
        </>
      )}
    </Card>
  );
}

export function PendingMoves({ headingLevel = 2, bare = false }: { headingLevel?: 2 | 3; bare?: boolean }) {
  const { data, error, load } = usePending();

  const moves = data?.moves ?? [];
  const nothing = data && !data.rules.length && !data.bringBacks.length && !data.waiting.length && !moves.length;
  const restoring = data?.bringBacks.filter((b) => b.state === "restoring").length ?? 0;
  const decided = () => {
    load();
    void refreshWaiting();
  };

  return (
    <Card as="section" padding="md" id="pending-moves" aria-label={bare ? "Pending moves" : undefined}>
      {!bare && (
        <CardHeader
          title="Pending moves"
          description="Moves people asked you to OK, files your storage is moving between Ready, Archive and Deep freeze, and files on their way back."
          level={headingLevel}
        />
      )}
      {error ? (
        <Banner
          tone="bad"
          className={bare ? undefined : "mt-3"}
          action={
            <Button type="button" size="sm" icon="refresh" onClick={load}>
              Try again
            </Button>
          }
        >
          Couldn’t load pending moves. {error}
        </Banner>
      ) : !data ? (
        <LoadingRegion label="Loading pending moves" className={cn("flex flex-col gap-2", !bare && "mt-3")}>
          <Skeleton className="h-12 w-full rounded-md" />
          <Skeleton className="h-12 w-full rounded-md" />
        </LoadingRegion>
      ) : nothing ? (
        <p className={cn("rounded-md bg-sunken px-4 py-3 text-small text-muted", !bare && "mt-3")}>
          Nothing is moving right now. Set a rule on a folder from its More options, or bring files back, and they show here.
        </p>
      ) : (
        <div className={cn("flex flex-col gap-4", !bare && "mt-2")}>
          {moves.length > 0 && (
            <ul aria-label="Moves waiting for your OK" id="waiting">
              {moves.map((m) => (
                <MoveRow key={m.id} move={m} onDone={decided} />
              ))}
            </ul>
          )}
          {data.waiting.length > 0 && (
            <ul aria-label="Deletions waiting for your OK">
              {data.waiting.map((w) => (
                <li key={w.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line py-3 first:border-t-0">
                  <Icon name="pause-shield" size={18} className="text-warn" />
                  <span className="min-w-0 flex-1 basis-60">
                    <span className="block font-semibold text-ink">{pausedSummary(w)}</span>
                    <span className="block text-small text-muted">
                      {pausedSub(w) ? `${pausedSub(w)} ` : ""}Waiting for your OK since {formatDay(w.createdAt)}
                    </span>
                  </span>
                  <Button size="sm" href={`/paused/${w.id}`}>
                    Decide
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {data.rules.length > 0 && (
            <ul aria-label="Folder rules">
              {data.rules.map((r) => (
                <RuleRow key={`${r.bucketId}:${r.prefix}`} rule={r} onRemoved={load} />
              ))}
            </ul>
          )}
          {data.bringBacks.length > 0 && (
            <div>
              <ul aria-label="Bring-backs">
                {data.bringBacks.map((b) => (
                  <BringBackRow key={`${b.bucketId}:${b.key}`} b={b} />
                ))}
              </ul>
              {restoring > 0 && <p className="mt-1 text-caption text-muted">Storage can’t stop a bring-back once it has started, so these finish on their own.</p>}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
