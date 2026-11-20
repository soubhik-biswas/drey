"use client";

import { useEffect, useRef } from "react";
import type { UploadJob, UploadManager } from "@/client/uploader";
import { formatBytes, formatWhen } from "@/client/format";
import { tickIn } from "@/client/motion";
import { Button, FileIcon, Icon, IconButton, MiddleEllipsis, cn, fileKind } from "@/components/ui";

const pct = (j: UploadJob) => Math.floor((j.loaded / Math.max(1, j.file.size)) * 100);

export function HandProgress({ value, tone = "action", label }: { value: number; tone?: "action" | "bad" | "muted"; label: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <span role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={v} className="mt-1.5 block h-1.5 w-full">
      <svg viewBox="0 0 200 6" preserveAspectRatio="none" className="block h-1.5 w-full" aria-hidden="true">
        <path d="M2 3c50-1.6 100 1.2 196-.4" fill="none" className="stroke-line" strokeWidth={3} strokeLinecap="round" />
        <path
          d="M2 3c50-1.6 100 1.2 196-.4"
          fill="none"
          pathLength={100}
          strokeDasharray="100 100"
          strokeDashoffset={100 - v}
          strokeWidth={3}
          strokeLinecap="round"
          className={cn(
            "transition-[stroke-dashoffset] duration-(--duration-base) ease-drey",
            tone === "action" && "stroke-action",
            tone === "bad" && "stroke-bad",
            tone === "muted" && "stroke-muted",
            v === 0 && "opacity-0",
          )}
        />
      </svg>
    </span>
  );
}

function DoneTick() {
  const path = useRef<SVGPathElement>(null);
  useEffect(() => {
    if (!path.current) return;
    const t = tickIn(path.current);
    return () => {
      t?.kill();
    };
  }, []);
  return (
    <span className="inline-flex size-8 shrink-0 items-center justify-center" role="img" aria-label="Uploaded">
      <svg viewBox="0 0 24 24" width={20} height={20} aria-hidden="true">
        <path
          ref={path}
          d="M4 12.8c1.6 1.4 3.2 3.2 4.6 5.2 2.8-5.4 6.6-9.6 11.6-13"
          fill="none"
          className="stroke-ok"
          strokeWidth={2.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

function shownPath(j: UploadJob) {
  if (j.key) return j.key.startsWith(j.prefix) ? j.key.slice(j.prefix.length) : j.key;
  return j.path;
}

function Status({ j }: { j: UploadJob }) {
  const size = formatBytes(j.file.size);
  switch (j.status) {
    case "uploading":
      return (
        <>
          {formatBytes(j.loaded)} of {size} · {pct(j)}%{j.partInfo ? ` · ${j.partInfo}` : ""}
        </>
      );
    case "queued":
      return <>Waiting · {size}</>;
    case "starting":
      return <>Starting · {size}</>;
    case "done":
      return <>Done · {size}</>;
    case "skipped":
      return <>Skipped, already there</>;
    case "cancelled":
      return <>Cancelled{j.loaded > 0 ? ` at ${pct(j)}%` : ""}</>;
    case "paused":
      return <>{j.loaded > 0 ? `Paused at ${pct(j)}%` : "Paused"} · {size}</>;
    case "error":
      return <>{j.error}</>;
    case "conflict":
      return <>Already in this folder · {size}</>;
  }
}

export function UploadRow({ j, m }: { j: UploadJob; m: UploadManager }) {
  const name = shownPath(j);
  const showBar = j.status === "uploading" || ((j.status === "paused" || j.status === "error") && j.loaded > 0);
  const cancellable = ["queued", "starting", "uploading", "conflict"].includes(j.status);
  const resumable = j.status === "error" || j.status === "cancelled" || j.status === "paused";
  const existing = j.conflict?.existing;
  return (
    <li
      data-job={j.id}
      className={cn(
        "flex gap-3 border-t border-line px-4 py-2.5",
        j.status === "conflict" ? "items-start bg-warn-tint" : "items-center",
        j.status === "error" && "bg-bad-tint",
      )}
    >
      <FileIcon kind={fileKind(name, j.file.type)} />
      <div className="min-w-0 flex-1">
        <span className="block" title={j.prefix + name}>
          <MiddleEllipsis text={name} className="text-small font-medium text-ink" />
        </span>
        <span
          className={cn(
            "block text-caption font-normal",
            j.status === "error" ? "text-bad" : "text-muted",
            j.status === "error" ? "break-words" : "ellipsis",
          )}
        >
          {j.status === "conflict" && <Icon name="warning" size={16} className="mr-1 -mt-0.5 inline text-warn" />}
          <Status j={j} />
        </span>
        {showBar && (
          <HandProgress
            value={pct(j)}
            tone={j.status === "error" ? "bad" : j.status === "paused" ? "muted" : "action"}
            label={`${name} upload progress`}
          />
        )}
        {j.status === "conflict" && (
          <div className="mt-1.5">
            {existing && (
              <p className="text-caption font-normal text-muted">
                The one already here is {formatBytes(existing.size)}, from {formatWhen(existing.lastModified, { style: "sentence" })}. Yours is{" "}
                {formatBytes(j.file.size)}, from {formatWhen(j.file.lastModified, { style: "sentence" })}.
              </p>
            )}
            {j.conflict?.suggestion && (
              <p className="mt-0.5 text-caption font-normal text-muted">
                Keep both saves yours as <span className="font-medium text-ink">{j.conflict.suggestion}</span>.
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              {j.conflict?.canReplace && (
                <Button type="button" size="sm" aria-label={`Replace ${name}`} onClick={() => m.resolve(j.id, "replace")}>
                  Replace
                </Button>
              )}
              <Button type="button" size="sm" aria-label={`Keep both, ${name}`} onClick={() => m.resolve(j.id, "keepBoth")}>
                Keep both
              </Button>
              <Button type="button" size="sm" variant="ghost" aria-label={`Skip ${name}`} onClick={() => m.resolve(j.id, "skip")}>
                Skip
              </Button>
            </div>
          </div>
        )}
      </div>
      {j.status === "done" && <DoneTick />}
      {resumable && (
        <Button
          type="button"
          size="sm"
          icon={j.status === "error" ? "refresh" : "play"}
          aria-label={`${j.status === "error" ? "Retry" : "Resume"} ${name}`}
          onClick={() => m.retryJob(j.id)}
        >
          {j.status === "error" ? "Retry" : "Resume"}
        </Button>
      )}
      {cancellable && <IconButton icon="close" label={`Cancel ${name}`} dense variant="ghost" tooltip={false} onClick={() => m.cancel(j.id)} />}
    </li>
  );
}
