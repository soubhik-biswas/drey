"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { fileHref, folderHref, formatDateTime, ROLE_TEXT } from "@/client/format";
import { Badge, Banner, Button, cardClass, EmptyState, FileIcon, fileKind, Icon, PageHeader, SkeletonRows } from "@/components/ui";
import type { Share } from "@/components/ShareDialog";
import { RequestUpdates } from "@/components/access/AccessInbox";
import { endsLong, isOver, roleOf, targetLabel } from "@/components/sharing/text";
import { ContinueRow } from "@/components/notifications/ContinueRow";

export default function SharedWithMePage() {
  const [shares, setShares] = useState<Share[] | null>(null);
  const [ownerName, setOwnerName] = useState<string | null>(null);
  const [error, setError] = useState("");
  const load = () => {
    setError("");
    api<{ shares: Share[]; ownerName?: string | null }>("/shared-with-me").then(
      (r) => (setShares(r.shares), setOwnerName(r.ownerName ?? null)),
      (e) => setError(errorText(e)),
    );
  };
  const asker = ownerName ?? "the owner";
  useEffect(load, []);

  return (
    <div className="flex max-w-[720px] flex-col gap-5">
      <PageHeader title="Shared with me" description="What people have shared with you, and when each one ends." />
      <ContinueRow limit={4} />
      <RequestUpdates />
      {error && (
        <Banner
          tone="bad"
          action={
            <Button size="sm" type="button" icon="refresh" onClick={load}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}
      {!shares && !error && <SkeletonRows rows={3} label="Loading shares" />}
      {shares && !shares.length && (
        <EmptyState
          pose="sleeping"
          title="Nothing shared with you yet"
          description={`Shares end on a date ${asker} picks. If one you need has ended, ask ${ownerName ?? "them"} to extend it.`}
          drawKey="shared-with-me"
        />
      )}
      {shares && shares.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {shares.map((s) => {
            const over = isOver(s);
            return (
              <li key={s.id}>
                <Link
                  href={s.targetType === "file" ? fileHref(s.bucketName!, s.target) : folderHref(s.bucketName!, s.target)}
                  className={cardClass({ interactive: true, padding: "sm", className: "flex items-start gap-3 text-ink no-underline" })}
                >
                  <FileIcon kind={s.targetType === "file" ? fileKind(s.targetName) : "folder"} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="font-semibold ellipsis">{s.targetName}</span>
                      {over && <Badge tone="trash">Ended</Badge>}
                    </span>
                    <span className="mt-0.5 block text-caption font-normal text-muted" title={formatDateTime(s.endsAt)}>
                      {ownerName ? `From ${ownerName}` : targetLabel(s.targetType)} · {roleOf(s.role)} · {endsLong(s)}
                      {over && ` · ask ${asker} to extend it`}
                    </span>
                    <span className="mt-1 block text-small text-muted">{ROLE_TEXT[s.role]}</span>
                    {s.message && (
                      <span className="mt-2 block border-l-2 border-line-strong pl-3 text-small text-ink">“{s.message}”</span>
                    )}
                  </span>
                  <Icon name="chev-r" size={18} className="mt-2.5 shrink-0 text-muted" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
