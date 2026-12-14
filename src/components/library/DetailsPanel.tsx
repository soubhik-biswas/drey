"use client";

import { tidyCameraLabel } from "@/lib/camera-name";
import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatBytes, formatDateTime, WALL_CLOCK } from "@/client/format";
import { Banner, Button, Card, FileIcon, LoadingRegion, Skeleton, StatusMark, Tabs, cn, fileKind } from "@/components/ui";
import { PathText } from "@/components/admin/PathText";
import { AccessList, type ShareSummary } from "@/components/viewer/AccessList";
import { kindLabel } from "@/components/viewer/detail";
import type { BrowserLinks } from "./types";
import { nameOfKey, parentPath, plural, storageName, storageState } from "./util";
import { StarToggle } from "./Star";
import { FileTags } from "@/components/tags/TagParts";

const ROW_WIDTHS = ["w-40", "w-56", "w-28"];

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
  bare,
  starred = false,
  onStar,
  tagsOpen,
  onTagsChange,
}: {
  bucketId: number;
  itemKey: string;
  bucketName: string;
  links: BrowserLinks;
  thumbUrl?: string;
  onShare?: () => void;
  bare?: boolean;
  starred?: boolean;
  onStar?: () => void;
  tagsOpen?: boolean;
  onTagsChange?: () => void;
}) {
  const [d, setD] = useState<Record<string, any> | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setD(null);
    setError("");
    api(`/object?bucket=${bucketId}&key=${encodeURIComponent(itemKey)}`).then(
      (r) => {
        if (live) setD(r);
      },
      (err) => {
        if (live) setError(errorText(err));
      },
    );
    return () => {
      live = false;
    };
  }, [bucketId, itemKey, attempt]);

  const isFolder = itemKey.endsWith("/");
  const name = d?.name ?? nameOfKey(itemKey);

  let body: React.ReactNode;
  if (error) {
    body = (
      <Banner
        tone="bad"
        title="Couldn’t load the details"
        action={
          <Button type="button" size="sm" icon="refresh" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </Button>
        }
      >
        {error}
      </Banner>
    );
  } else if (!d) {
    body = (
      <LoadingRegion label="Loading details" className="grid gap-3">
        {thumbUrl && !isFolder && <Skeleton className="h-40 w-full rounded-md" />}
        <div>
          {Array.from({ length: isFolder ? 5 : 6 }, (_, i) => (
            <div key={i} className="border-t border-line py-2.5 first:border-t-0">
              <Skeleton className="my-1 h-2.5 w-16" />
              <Skeleton className={cn("mt-1.5 mb-1 h-3.5", ROW_WIDTHS[i % ROW_WIDTHS.length])} />
            </div>
          ))}
        </div>
      </LoadingRegion>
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
            <PathText path={d.key} className="text-small" />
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
              {d.media?.takenAt && <Row label="Taken">{formatDateTime(d.media.takenAt, WALL_CLOCK)}</Row>}
              {d.media?.camera && <Row label="Camera">{tidyCameraLabel(d.media.camera)}</Row>}
              <Row label="Size">
                {formatBytes(d.size)}
                {d.media?.width && d.media?.height ? ` · ${d.media.width} × ${d.media.height}` : ""}
              </Row>
              <Row label="Last change">{formatDateTime(d.lastModified)}</Row>
              <Row label="Type">{kindLabel(name, d.contentType)}</Row>
              <Row label="Storage">{mark ? <StatusMark state={mark} label={storageName(d.storageClass)} /> : storageName(d.storageClass)}</Row>
            </>
          )}
        </dl>
        {d.type === "file" && <FileTags bucketId={bucketId} fileKey={d.key} canModify={!!d.can?.modify} autoOpen={tagsOpen} onChanged={onTagsChange} />}
      </div>
    );
    const shares: ShareSummary[] | undefined = d.shares;
    const access = <AccessList shares={shares ?? []} onShare={onShare} />;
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

  if (bare) return <div className="pt-1">{body}</div>;

  return (
    <Card as="aside" padding="md" aria-label={`Details for ${name}`} className="motion-safe:animate-rise-in">
      <div className="mb-3 flex min-w-0 items-center gap-3">
        <FileIcon kind={isFolder ? "folder" : fileKind(name, d?.contentType)} />
        <h2 className="min-w-0 flex-1 text-h3 break-words text-ink">{name}</h2>
        {onStar && <StarToggle starred={starred} onToggle={onStar} />}
      </div>
      {body}
    </Card>
  );
}
