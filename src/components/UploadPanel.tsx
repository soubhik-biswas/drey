"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { uploads, type UploadJob } from "@/client/uploader";
import { formatBytes, formatDate } from "@/client/format";

const empty: UploadJob[] = [];

export function useUploads() {
  const m = uploads();
  return useSyncExternalStore(
    (fn) => m.subscribe(fn),
    () => m.jobs,
    () => empty,
  );
}

export function UploadPanel() {
  const jobs = useUploads();
  const m = uploads();
  const active = jobs.filter((j) => ["queued", "starting", "uploading"].includes(j.status));

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (m.jobs.some((j) => ["queued", "starting", "uploading"].includes(j.status))) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [m]);

  const rate = useRef<{ at: number; bytes: number } | null>(null);
  const totalBytes = jobs.filter((j) => !["skipped", "cancelled"].includes(j.status)).reduce((a, j) => a + j.file.size, 0);
  const doneBytes = jobs.reduce((a, j) => a + (j.status === "done" ? j.file.size : j.loaded), 0);
  if (active.length && !rate.current) rate.current = { at: Date.now(), bytes: doneBytes };
  if (!active.length) rate.current = null;
  const elapsed = rate.current ? (Date.now() - rate.current.at) / 1000 : 0;
  const speed = rate.current && elapsed > 3 ? (doneBytes - rate.current.bytes) / elapsed : 0;
  const eta = speed > 0 ? Math.round((totalBytes - doneBytes) / speed / 60) : null;

  if (!jobs.length) return null;
  const conflicts = jobs.filter((j) => j.status === "conflict");
  const paused = jobs.some((j) => j.status === "paused");
  return (
    <aside className="uploads" aria-label="Uploads">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <strong>
          {active.length ? `Uploading ${active.length} file${active.length === 1 ? "" : "s"}` : "Uploads finished"}
        </strong>
        <button type="button" onClick={() => m.clearFinished()}>
          Clear finished
        </button>
      </div>
      <p className="muted">
        {formatBytes(doneBytes)} of {formatBytes(totalBytes)}
        {eta !== null && active.length ? ` · about ${eta < 1 ? "1" : eta} min` : ""} · straight to S3 · 2 files at a time, 4 parts each
      </p>
      <div className="row">
        {active.length > 0 && (
          <button type="button" onClick={() => m.pauseAll()}>
            Pause all
          </button>
        )}
        {paused && (
          <button type="button" onClick={() => m.resumeAll()}>
            Resume all
          </button>
        )}
      </div>
      {conflicts.length > 1 && (
        <div className="panel">
          {conflicts.length} files already exist. For all of them:{" "}
          {conflicts.every((c) => c.conflict?.canReplace) && (
            <button type="button" onClick={() => m.resolve(conflicts[0].id, "replace", true)}>
              Replace
            </button>
          )}{" "}
          <button type="button" onClick={() => m.resolve(conflicts[0].id, "keepBoth", true)}>
            Keep both
          </button>{" "}
          <button type="button" onClick={() => m.resolve(conflicts[0].id, "skip", true)}>
            Skip
          </button>
        </div>
      )}
      <ul style={{ listStyle: "none", padding: 0, margin: 0 }} className="stack">
        {jobs.map((j) => (
          <li key={j.id}>
            <div className="mono" style={{ wordBreak: "break-all" }}>
              {j.key ?? j.prefix + j.path}
            </div>
            <div className="row muted">
              <span>{formatBytes(j.file.size)}</span>
              <span>
                {j.status === "uploading" && `${Math.floor((j.loaded / Math.max(1, j.file.size)) * 100)}%${j.partInfo ? ` · ${j.partInfo}` : ""}`}
                {j.status === "queued" && "Waiting"}
                {j.status === "starting" && "Starting"}
                {j.status === "done" && <span className="ok">Done</span>}
                {j.status === "skipped" && "Skipped, already there"}
                {j.status === "cancelled" && "Cancelled"}
                {j.status === "paused" && "Paused"}
                {j.status === "error" && <span className="error">{j.error}</span>}
              </span>
            </div>
            {j.status === "uploading" && <progress max={j.file.size} value={j.loaded} style={{ width: "100%" }} />}
            {j.status === "conflict" && (
              <div className="row">
                <span className="warn">
                  Already in this folder.
                  {j.conflict?.existing &&
                    ` The one in the bucket is ${formatBytes(j.conflict.existing.size)} from ${formatDate(j.conflict.existing.lastModified)}. Yours is ${formatBytes(j.file.size)} from ${formatDate(j.file.lastModified)}.`}
                </span>
                {j.conflict?.canReplace && (
                  <button type="button" onClick={() => m.resolve(j.id, "replace")}>
                    Replace
                  </button>
                )}
                <button type="button" onClick={() => m.resolve(j.id, "keepBoth")}>
                  Keep both{j.conflict?.suggestion ? ` (${j.conflict.suggestion})` : ""}
                </button>
                <button type="button" onClick={() => m.resolve(j.id, "skip")}>
                  Skip
                </button>
              </div>
            )}
            <div className="row">
              {["queued", "starting", "uploading", "conflict"].includes(j.status) && (
                <button type="button" onClick={() => m.cancel(j.id)}>
                  Cancel
                </button>
              )}
              {(j.status === "error" || j.status === "cancelled" || j.status === "paused") && (
                <button type="button" onClick={() => m.retryJob(j.id)}>
                  {j.status === "error" ? "Retry" : "Resume"}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </aside>
  );
}
