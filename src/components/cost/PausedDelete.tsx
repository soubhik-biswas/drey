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
};

const count = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "file" : "files"}`;
const firstName = (name: string) => name.split(/\s+/)[0] || name;

export function PausedDeleteCard({ item, onChange }: { item: PausedDeleteItem; onChange: (next: PausedDeleteItem) => void }) {
  const [busy, setBusy] = useState<"approve" | "decline" | null>(null);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const who = item.byLink ? "The person using the link" : firstName(item.actor);
  const decided = item.state !== "waiting";

  async function decide(kind: "approve" | "decline") {
    setBusy(kind);
    setError(null);
    try {
      const r = await api<{ item: PausedDeleteItem }>(`/paused-deletes/${item.id}/${kind}`, { body: {} });
      onChange(r.item);
      toast.ok(kind === "approve" ? `Deleted ${count(r.item.deleted ?? 0)}` : `Kept all ${count(item.files)}`, { description: item.byLink ? undefined : `${who} gets a notification.` });
    } catch (err) {
      setError({ message: errorText(err), code: err instanceof ApiError ? err.code : undefined });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card as="section" padding="lg" className="max-w-[720px]">
      <div className="flex items-start gap-4 max-sm:flex-col">
        <Mascot pose="guarding" size={72} drawKey="paused-delete" className="shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-label tracking-[0.06em] text-muted uppercase">{decided ? "Decided" : "Paused for you"}</p>
          <h1 className="mt-1 text-h2 text-ink">
            {item.actor} wants to delete {count(item.files)} from {item.place}
          </h1>
          <p className="mt-1 text-body text-muted tnum">
            That’s more than usual, so Drey paused it before anything was deleted. {formatBytes(item.bytes)} in all, asked {formatWhen(item.createdAt, { style: "sentence" })}.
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

      {decided ? (
        <div className="mt-5">
          <Banner tone={item.state === "declined" ? "ok" : "neutral"} title={item.state === "declined" ? "You kept the files" : `Deleted ${count(item.deleted ?? 0)}`}>
            {item.state === "declined"
              ? `Nothing was deleted.${item.byLink ? "" : ` ${who} has been told.`}`
              : item.recoverable
                ? "They’re in Recently deleted, where you can bring them back."
                : "This storage doesn’t keep earlier copies, so they’re gone for good."}{" "}
            {item.decidedAt ? `${item.decidedBy ?? "You"} chose ${formatWhen(item.decidedAt, { style: "sentence" })}.` : ""}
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
                    Keep the files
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
          <div className="mt-5 flex items-center gap-3 max-sm:flex-col max-sm:items-stretch">
            <Button type="button" icon="trash" loading={busy === "approve"} disabled={!!busy} onClick={() => void decide("approve")}>
              {busy === "approve" ? "Deleting" : "Let it go ahead"}
            </Button>
            <span className="flex-1 max-sm:hidden" />
            <Button type="button" variant="primary" icon="shield-check" loading={busy === "decline"} disabled={!!busy} onClick={() => void decide("decline")}>
              Stop it and keep the files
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
