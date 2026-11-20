"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { uploads, type UploadJob } from "@/client/uploader";
import { formatBytes } from "@/client/format";
import { riseIn } from "@/client/motion";
import { Button, Icon, IconButton, Progress, ProgressRing, cn } from "@/components/ui";
import { UploadRow } from "@/components/upload/UploadRow";

const empty: UploadJob[] = [];

export function useUploads() {
  const m = uploads();
  return useSyncExternalStore(
    (fn) => m.subscribe(fn),
    () => m.jobs,
    () => empty,
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

function etaText(minutes: number) {
  if (minutes >= 90) return `about ${Math.round(minutes / 60)} h left`;
  return `about ${minutes < 1 ? 1 : minutes} min left`;
}

function folderName(jobs: UploadJob[]) {
  const prefixes = new Set(jobs.map((j) => j.prefix));
  if (prefixes.size !== 1) return null;
  const p = [...prefixes][0].replace(/\/$/, "");
  return p ? p.split("/").pop()! : null;
}

export function UploadPanel({ bottomBar = true, viewerBar = false }: { bottomBar?: boolean; viewerBar?: boolean } = {}) {
  const jobs = useUploads();
  const m = uploads();
  const active = jobs.filter((j) => ["queued", "starting", "uploading"].includes(j.status));
  const [collapsed, setCollapsed] = useState(false);
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const seen = useRef(new Set<string>());
  const tweens = useRef<{ kill: () => void }[]>([]);
  const trayRef = useRef<HTMLElement>(null);
  const hasJobs = jobs.length > 0;

  useLayoutEffect(() => {
    const el = trayRef.current;
    if (!hasJobs || !el) return;
    const root = document.documentElement;
    const ro = new ResizeObserver(() => root.style.setProperty("--tray-height", `${el.offsetHeight}px`));
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--tray-height");
    };
  }, [hasJobs]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (m.jobs.some((j) => ["queued", "starting", "uploading"].includes(j.status))) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [m]);

  const conflictCount = jobs.filter((j) => j.status === "conflict").length;
  const lastConflicts = useRef(0);
  useEffect(() => {
    if (conflictCount > lastConflicts.current) setCollapsed(false);
    lastConflicts.current = conflictCount;
  }, [conflictCount]);

  const idKey = jobs.map((j) => j.id).join("|");
  useLayoutEffect(() => {
    const ids = new Set(idKey.split("|"));
    for (const id of seen.current) if (!ids.has(id)) seen.current.delete(id);
    const list = listRef.current;
    if (!list) return;
    const fresh = [...list.querySelectorAll<HTMLElement>("[data-job]")].filter((el) => !seen.current.has(el.dataset.job!));
    for (const el of fresh) seen.current.add(el.dataset.job!);
    if (fresh.length) {
      const t = riseIn(fresh, { stagger: 0.04, max: 8 });
      if (t) tweens.current = [...tweens.current.slice(-7), t];
    }
  }, [idKey, collapsed]);

  useEffect(() => () => tweens.current.forEach((t) => t.kill()), []);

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
  const failed = jobs.filter((j) => j.status === "error").length;
  const counted = jobs.filter((j) => !["skipped", "cancelled"].includes(j.status));
  const doneCount = counted.filter((j) => j.status === "done").length;
  const percent = totalBytes ? Math.floor((doneBytes / totalBytes) * 100) : 0;
  const allSent = !active.length && !conflicts.length && !paused && !failed && doneCount > 0;
  const folder = folderName(jobs);

  const title = active.length
    ? `Uploading ${plural(active.length, "file")}`
    : conflicts.length
      ? `${plural(conflicts.length, "file")} need${conflicts.length === 1 ? "s" : ""} a choice`
      : paused
        ? "Uploads paused"
        : allSent
          ? "All sent"
          : "Uploads finished";
  const note = active.length
    ? `${doneCount.toLocaleString("en-GB")} of ${counted.length.toLocaleString("en-GB")}${eta !== null ? ` · ${etaText(eta)}` : ""}`
    : allSent && folder
      ? `In ${folder}`
      : failed
        ? `${plural(failed, "file")} didn't finish`
        : `${doneCount.toLocaleString("en-GB")} of ${counted.length.toLocaleString("en-GB")}`;
  const announce = active.length ? "Uploading files" : failed && title === "Uploads finished" ? `${title}. ${note}` : title;

  return (
    <aside
      ref={trayRef}
      aria-label="Uploads"
      className={cn(
        "fixed z-40 flex flex-col overflow-hidden border border-line bg-surface text-body text-ink motion-safe:animate-rise-in",
        "max-md:inset-x-0 max-md:rounded-t-[24px] max-md:border-x-0 max-md:border-b-0 max-md:shadow-[0_-12px_40px_rgba(20,27,43,.18)]",
        bottomBar
          ? "max-md:bottom-[calc(var(--bottombar-height)+var(--safe-bottom))]"
          : viewerBar
            ? "max-md:bottom-[calc(65px+var(--safe-bottom))]"
            : "max-md:bottom-0 max-md:pb-safe",
        "md:right-5 md:bottom-[calc(20px+var(--safe-bottom))] md:w-[420px] md:max-w-[calc(100vw-40px)] md:rounded-[16px] md:shadow-xl",
        "lg:right-6 lg:bottom-[calc(24px+var(--safe-bottom))]",
      )}
    >
      <span aria-hidden="true" className="mx-auto mt-2.5 mb-0.5 block h-[5px] w-10 rounded-[3px] bg-line-strong md:hidden" />
      <div className="flex items-center gap-3 px-4 py-3.5 max-md:pt-2">
        <ProgressRing value={percent} done={allSent} label={allSent ? "All files sent" : `Upload progress, ${percent}%`} />
        <div className="min-w-0 flex-1">
          <b className="block font-semibold ellipsis">{title}</b>
          <span className="block text-caption font-normal text-muted ellipsis">{note}</span>
          <span className="sr-only" role="status">
            {announce}
          </span>
        </div>
        <IconButton
          icon="chev-d"
          label={collapsed ? "Show uploads" : "Hide uploads"}
          dense
          variant="ghost"
          aria-expanded={!collapsed}
          aria-controls={listId}
          onClick={() => setCollapsed((c) => !c)}
          className={cn("transition-[rotate] duration-(--duration-quick) ease-move", collapsed && "rotate-180")}
        />
      </div>
      <div className="px-4 pb-3">
        <Progress value={percent} tone={failed && !active.length ? "bad" : "action"} label="All uploads" />
        <p className="mt-1.5 text-caption font-normal text-muted">
          {formatBytes(doneBytes)} of {formatBytes(totalBytes)}
        </p>
      </div>
      {!collapsed && (
        <div id={listId}>
          {conflicts.length > 1 && (
            <div className="border-t border-line bg-warn-tint px-4 py-3">
              <p className="flex items-center gap-2 text-small font-semibold">
                <Icon name="warning" size={18} className="text-warn" />
                {conflicts.length} files are already in this folder
              </p>
              <p className="mt-0.5 text-caption font-normal text-muted">Choose once for all of them.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {conflicts.every((c) => c.conflict?.canReplace) && (
                  <Button type="button" size="sm" onClick={() => m.resolve(conflicts[0].id, "replace", true)}>
                    Replace all
                  </Button>
                )}
                <Button type="button" size="sm" onClick={() => m.resolve(conflicts[0].id, "keepBoth", true)}>
                  Keep both for all
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => m.resolve(conflicts[0].id, "skip", true)}>
                  Skip all
                </Button>
              </div>
            </div>
          )}
          <ul ref={listRef} className="m-0 max-h-[min(360px,45dvh)] list-none overflow-y-auto overscroll-contain p-0 max-md:max-h-[38dvh]">
            {jobs.map((j) => (
              <UploadRow key={j.id} j={j} m={m} />
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-line px-4 py-2.5 text-caption font-normal text-muted">
            <span className="flex min-w-0 flex-1 items-center gap-2 max-sm:basis-full">
              <Icon name="shield-check" size={16} />
              Straight to your storage · keep this tab open until it finishes
            </span>
            {active.length > 0 && (
              <Button type="button" size="sm" variant="ghost" icon="pause" onClick={() => m.pauseAll()}>
                Pause all
              </Button>
            )}
            {paused && (
              <Button type="button" size="sm" variant="ghost" icon="play" onClick={() => m.resumeAll()}>
                Resume all
              </Button>
            )}
            <Button type="button" size="sm" variant="ghost" onClick={() => m.clearFinished()}>
              Clear finished
            </Button>
          </div>
        </div>
      )}
    </aside>
  );
}
