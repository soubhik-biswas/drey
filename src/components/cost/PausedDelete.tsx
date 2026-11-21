"use client";

import Link from "next/link";
import { useState } from "react";
import { api, ApiError, errorText } from "@/client/api";
import { formatBytes, formatWhen } from "@/client/format";
import { Banner, Button, Card, FileIcon, Icon, Mascot, toast } from "@/components/ui";

export type PausedDeleteItem = {
  id: number;
  bucketId: number;
  recoverable: boolean;
  byLink: boolean;
  actor: string;
  place: string;
  files: number;
  bytes: number;
  groups: { name: string; folder: boolean; files: number }[];
  createdAt: number;
  state: "waiting" | "approved" | "declined";
  decidedAt: number | null;
  decidedBy: string | null;
  deleted: number | null;
  early?: number;
  restored?: number | null;
};

const count = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "file" : "files"}`;
const firstName = (name: string) => name.split(/\s+/)[0] || name;

export function pausedSummary(i: PausedDeleteItem): string {
  const early = i.early ?? 0;
  return early ? `${i.actor} is deleting ${count(i.files)} from ${i.place}` : `${i.actor} wants to delete ${count(i.files)} from ${i.place}`;
}

export function pausedSub(i: PausedDeleteItem): string | null {
  const early = i.early ?? 0;
  return early ? `The first ${early.toLocaleString("en-GB")} are in Recently deleted; the other ${(i.files - early).toLocaleString("en-GB")} wait for you.` : null;
}

function decidedWords(item: PausedDeleteItem, who: string): { tone: "ok" | "neutral"; title: string; body: string } {
  const told = item.byLink ? "" : ` ${who} has been told.`;
  if (item.state === "declined") {
    const restored = item.restored ?? 0;
    return restored
      ? { tone: "ok", title: `You stopped it and brought back ${count(restored)}`, body: `Everything is back where it was.${told}` }
      : { tone: "ok", title: "You kept the files", body: `Nothing was deleted.${told}` };
  }
  return {
    tone: "neutral",
    title: `Deleted ${count(item.deleted ?? 0)}`,
    body: item.recoverable ? "They’re in Recently deleted, where you can bring them back." : "This storage doesn’t keep earlier copies, so they’re gone for good.",
  };
}

export function PausedDeleteCard({ item, onChange }: { item: PausedDeleteItem; onChange: (next: PausedDeleteItem) => void }) {
  const [busy, setBusy] = useState<"approve" | "decline" | null>(null);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const who = item.byLink ? "The person using the link" : firstName(item.actor);
  const decided = item.state !== "waiting";
  const early = item.early ?? 0;
  const rest = item.files - early;

  async function decide(kind: "approve" | "decline") {
    setBusy(kind);
    setError(null);
    try {
      const r = await api<{ item: PausedDeleteItem }>(`/paused-deletes/${item.id}/${kind}`, { body: {} });
      onChange(r.item);
      const done = kind === "approve" ? `Deleted ${count(r.item.deleted ?? 0)}` : r.item.restored ? `Brought back ${count(r.item.restored)}` : `Kept all ${count(item.files)}`;
      toast.ok(done, { description: item.byLink ? undefined : `${who} gets a notification.` });
    } catch (err) {
      setError({ message: errorText(err), code: err instanceof ApiError ? err.code : undefined });
    } finally {
      setBusy(null);
    }
  }

  const stopLabel = early ? `Stop and restore the ${early.toLocaleString("en-GB")}` : "Stop it and keep the files";
  const words = decided ? decidedWords(item, who) : null;

  return (
    <Card as="section" padding="lg" className="max-w-[720px]">
      <div className="flex items-start gap-4 max-sm:flex-col">
        <Mascot pose="guarding" size={72} drawKey="paused-delete" className="shrink-0" />
        <div className="min-w-0 flex-1">
          <p className={decided ? "text-label tracking-[0.06em] text-muted uppercase" : "text-label tracking-[0.06em] text-bad uppercase"}>{decided ? "Decided" : "Paused for you"}</p>
          <h1 className="mt-1 text-h2 text-ink">{pausedSummary(item)}</h1>
          <p className="mt-1 text-body text-muted tnum">
            {early
              ? `That’s more than usual, so Drey paused it after the first ${early.toLocaleString("en-GB")}. Those ${early.toLocaleString("en-GB")} are in Recently deleted; the other ${rest.toLocaleString("en-GB")} stay until you choose.`
              : "That’s more than usual, so Drey paused it before anything was deleted."}{" "}
            {formatBytes(item.bytes)} in all, asked {formatWhen(item.createdAt, { style: "sentence" })}.
          </p>
        </div>
      </div>

      <ul className="mt-5 rounded-lg border border-line" aria-label="What would be deleted">
        {item.groups.map((g) => (
          <li key={g.name} className="flex min-h-(--row-height) items-center gap-3 border-t border-line px-4 py-2 first:border-t-0">
            <FileIcon kind={g.folder ? "folder" : "image"} size="sm" />
            <span className="min-w-0 flex-1 ellipsis text-ink">{g.name}</span>
            <span className="text-small text-muted tnum">{count(g.files)}</span>
            {item.state === "declined" && <Icon name="ok" size={16} className="text-ok motion-safe:animate-rise-in" label="Kept" />}
          </li>
        ))}
      </ul>

      {words ? (
        <div className="mt-5">
          <Banner tone={words.tone} title={words.title}>
            {words.body} {item.decidedAt ? `${item.decidedBy ?? "You"} chose ${formatWhen(item.decidedAt, { style: "sentence" })}.` : ""}
          </Banner>
          {item.state === "approved" && item.recoverable && (
            <Button href="/deleted" size="sm" icon="trash" className="mt-3">
              Open Recently deleted
            </Button>
          )}
        </div>
      ) : (
        <>
          {error && (
            <Banner
              tone="bad"
              className="mt-5"
              action={
                error.code === "access_ended" ? (
                  <Button type="button" size="sm" icon="shield-check" loading={busy === "decline"} onClick={() => void decide("decline")}>
                    {early ? `Restore the ${early.toLocaleString("en-GB")}` : "Keep the files"}
                  </Button>
                ) : (
                  <Button type="button" size="sm" icon="refresh" onClick={() => setError(null)}>
                    Dismiss
                  </Button>
                )
              }
            >
              {error.message}
            </Banner>
          )}
          {!item.recoverable && (
            <Banner tone="warn" className="mt-5" title="Deleting here can’t be undone">
              This storage doesn’t keep earlier copies, so if you let it go ahead the files are gone for good.
            </Banner>
          )}
          {early > 0 && (
            <p className="mt-5 flex items-start gap-2 text-small text-muted">
              <Icon name="trash" size={16} className="mt-0.5 shrink-0" />
              <span>
                The first {count(early)} can be seen in <Link href="/deleted">Recently deleted</Link>. Stopping brings them back to their folders.
              </span>
            </p>
          )}
          <div className="mt-5 flex items-center gap-3 max-sm:flex-col max-sm:items-stretch">
            <Button type="button" icon="trash" loading={busy === "approve"} disabled={!!busy} onClick={() => void decide("approve")}>
              {busy === "approve" ? "Deleting" : early ? "Let it continue" : "Let it go ahead"}
            </Button>
            <span className="flex-1 max-sm:hidden" />
            <Button type="button" variant="primary" icon={early ? "restore" : "shield-check"} loading={busy === "decline"} disabled={!!busy} onClick={() => void decide("decline")}>
              {busy === "decline" ? (early ? "Restoring" : "Keeping") : stopLabel}
            </Button>
          </div>
          <p className="mt-4 text-small text-muted">
            {who} sees that it’s waiting for you until you choose. Change the limit in <Link href="/settings/protection#guests">Settings › Protection</Link>.
          </p>
        </>
      )}
    </Card>
  );
}
