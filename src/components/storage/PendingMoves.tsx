"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { fileHref, folderHref, formatDay, formatWhen } from "@/client/format";
import { Banner, Button, Card, CardHeader, FileIcon, Icon, Skeleton, StatusMark, fileKind, toast } from "@/components/ui";
import type { PausedDeleteItem } from "@/components/cost/PausedDelete";
import { RuleProgressText, ruleWords, type Rule, type RuleProgress } from "./RuleView";
import { PLACE_NAME, placeLabel, type ComingBack } from "./words";

type Pending = {
  rules: (Rule & RuleProgress & { bucketName: string })[];
  bringBacks: (ComingBack & { bucketId: number; bucketName: string })[];
  waiting: PausedDeleteItem[];
};

const plural = (n: number, word: string) => `${n.toLocaleString("en-GB")} ${word}${n === 1 ? "" : "s"}`;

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

export function PendingMoves() {
  const [data, setData] = useState<Pending | null>(null);
  const [error, setError] = useState("");

  const load = () => {
    setError("");
    api<Pending>("/storage/pending").then(setData, (err) => setError(errorText(err)));
  };
  useEffect(load, []);

  const nothing = data && !data.rules.length && !data.bringBacks.length && !data.waiting.length;
  const restoring = data?.bringBacks.filter((b) => b.state === "restoring").length ?? 0;

  return (
    <Card as="section" padding="md" id="pending-moves">
      <CardHeader title="Pending moves" description="Files Amazon is moving between Ready, Archive and Deep freeze, and files on their way back." />
      {error ? (
        <Banner
          tone="bad"
          className="mt-3"
          action={
            <Button type="button" size="sm" icon="refresh" onClick={load}>
              Try again
            </Button>
          }
        >
          Couldn’t load pending moves. {error}
        </Banner>
      ) : !data ? (
        <div className="mt-3 flex flex-col gap-2" role="status" aria-label="Loading pending moves">
          <Skeleton className="h-12 w-full rounded-md" />
          <Skeleton className="h-12 w-full rounded-md" />
        </div>
      ) : nothing ? (
        <p className="mt-3 rounded-md bg-sunken px-4 py-3 text-small text-muted">
          Nothing is moving right now. Set a rule on a folder from its More options, or bring files back, and they show here.
        </p>
      ) : (
        <div className="mt-2 flex flex-col gap-4">
          {data.waiting.length > 0 && (
            <ul aria-label="Waiting for your OK">
              {data.waiting.map((w) => (
                <li key={w.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line py-3 first:border-t-0">
                  <Icon name="pause-shield" size={18} className="text-warn" />
                  <span className="min-w-0 flex-1 basis-60">
                    <span className="block font-semibold text-ink">
                      {w.actor} wants to delete {plural(w.files, "file")} from {w.place}
                    </span>
                    <span className="block text-small text-muted">Waiting for your OK since {formatDay(w.createdAt)}</span>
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
              {restoring > 0 && <p className="mt-1 text-caption text-muted">Amazon can’t stop a bring-back once it has started, so these finish on their own.</p>}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
