"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatBytes, formatDateTime, formatEnds, ROLE_LABEL } from "@/client/format";
import { Avatar, Banner, Button, Card, FileIcon, Icon, Skeleton, StatusMark, Tabs, fileKind } from "@/components/ui";
import type { BrowserLinks } from "./types";
import { nameOfKey, parentPath, plural, storageName, storageState } from "./util";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-line py-2.5 first:border-t-0">
      <dt className="text-caption font-normal text-muted">{label}</dt>
      <dd className="mt-0.5 text-body break-words text-ink">{children}</dd>
    </div>
  );
}

export function DetailsPanel({
  bucketId,
  itemKey,
  bucketName,
  links,
  thumbUrl,
  onShare,
}: {
  bucketId: number;
  itemKey: string;
  bucketName: string;
  links: BrowserLinks;
  thumbUrl?: string;
  onShare?: () => void;
}) {
  const [d, setD] = useState<Record<string, any> | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    setD(null);
    setError("");
    api(`/object?bucket=${bucketId}&key=${encodeURIComponent(itemKey)}`).then(setD, (err) => setError(errorText(err)));
  }, [bucketId, itemKey]);

  const isFolder = itemKey.endsWith("/");
  const name = d?.name ?? nameOfKey(itemKey);

  let body: React.ReactNode;
  if (error) {
    body = <Banner tone="bad">{error}</Banner>;
  } else if (!d) {
    body = (
      <div role="status" aria-label="Loading details" className="grid gap-3">
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-3 w-40" />
        <Skeleton className="h-3 w-32" />
      </div>
    );
  } else {
    const mark = d.type === "folder" ? null : storageState(d.storageClass);
    const where = parentPath(d.key);
    const details = (
      <div className="grid gap-3">
        {thumbUrl && d.type !== "folder" && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumbUrl} alt="" className="h-40 w-full rounded-md bg-sunken object-cover" />
        )}
        {(d.restore === "archived" || d.restore === "restoring") && (
          <Banner
            tone="info"
            icon={mark === "freeze" ? "freeze" : "archive"}
            title={d.restore === "restoring" ? "Coming back" : mark === "freeze" ? "In Deep freeze" : "In Archive"}
            action={
              d.restore === "archived" && (
                <Button size="sm" href={links.file(bucketName, d.key)} icon="restore">
                  Bring it back
                </Button>
              )
            }
          >
            {d.restore === "restoring" ? "A temporary copy is on its way. Check back later." : "Open the file to bring back a copy. It takes minutes to hours and costs a little extra."}
          </Banner>
        )}
        <dl>
          <Row label="Where">{where || bucketName}</Row>
          <Row label="Real name in storage">
            <span className="font-mono text-small break-all">{d.key}</span>
          </Row>
          {d.type === "folder" ? (
            <>
              <Row label="Contents">
                {plural(d.stats.kinds.image ?? 0, "photo")} · {plural(d.stats.kinds.video ?? 0, "video")} · {plural(d.stats.items, "file")} ·{" "}
                {plural(d.stats.folders, "folder")}
              </Row>
              <Row label="Size">{formatBytes(d.stats.bytes)}</Row>
              <Row label="Last change">{formatDateTime(d.stats.lastModified)}</Row>
            </>
          ) : (
            <>
              {d.media?.takenAt && <Row label="Taken">{formatDateTime(d.media.takenAt)}</Row>}
              {d.media?.camera && <Row label="Camera">{d.media.camera}</Row>}
              <Row label="Size">
                {formatBytes(d.size)}
                {d.media?.width && d.media?.height ? ` · ${d.media.width} × ${d.media.height}` : ""}
              </Row>
              <Row label="Last change">{formatDateTime(d.lastModified)}</Row>
              <Row label="Type">{d.contentType ?? "—"}</Row>
              <Row label="Kept as">{mark ? <StatusMark state={mark} label={storageName(d.storageClass)} /> : storageName(d.storageClass)}</Row>
            </>
          )}
        </dl>
      </div>
    );
    const shares: any[] | undefined = d.shares;
    const access = (
      <div>
        {shares?.length ? (
          <ul>
            {shares.map((s) => {
              const who = s.kind === "link" ? "Link" : (s.person?.name ?? s.person?.email ?? "Someone");
              return (
                <li key={s.id} className="flex items-center gap-3 border-t border-line py-3 first:border-t-0">
                  {s.kind === "link" ? (
                    <span aria-hidden="true" className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-selected text-link">
                      <Icon name="link" size={16} />
                    </span>
                  ) : (
                    <Avatar name={who} seed={s.person?.email ?? who} size="sm" decorative />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold ellipsis">{who}</span>
                    <span className="block text-small text-muted">
                      {ROLE_LABEL[s.role] ?? s.role} · {s.endsAt ? formatEnds(s.endsAt) : "No end date"}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-body text-muted">Not shared yet.</p>
        )}
        {onShare && (
          <Button type="button" block icon="share" className="mt-3" onClick={onShare}>
            Share
          </Button>
        )}
      </div>
    );
    body = shares && (shares.length > 0 || onShare) ? (
      <Tabs
        aria-label="Details"
        defaultValue="details"
        panelClassName="pt-3"
        items={[
          { value: "details", label: "Details", icon: "info", content: details },
          { value: "access", label: "Access", icon: "group", count: shares.length || undefined, content: access },
        ]}
      />
    ) : (
      details
    );
  }

  return (
    <Card as="aside" padding="md" aria-label={`Details for ${name}`} className="motion-safe:animate-rise-in">
      <div className="mb-3 flex min-w-0 items-center gap-3">
        <FileIcon kind={isFolder ? "folder" : fileKind(name, d?.contentType)} />
        <h2 className="min-w-0 flex-1 text-h3 break-words text-ink">{name}</h2>
      </div>
      {body}
    </Card>
  );
}
