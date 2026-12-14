"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { uploads, type UploadJob } from "@/client/uploader";
import { formatBytes, plural } from "@/client/format";
import { riseIn } from "@/client/motion";
import { entryText, tray, trayHeading, type TrayEntry } from "@/client/tray";
import { closeOffer, startsFolded, trayDock, trayPlace, undoPending, watchTrayDock, type TrayPlace } from "@/client/tray-place";
import { Button, Icon, IconButton, Progress, ProgressRing, WaitMark, cn, useKept, useLeave, useMediaQuery } from "@/components/ui";
import { TrayRow } from "@/components/upload/TrayRow";
import { UploadRow } from "@/components/upload/UploadRow";

const empty: UploadJob[] = [];
const none: TrayEntry[] = [];

export function useUploads() {
  const m = uploads();
  return useSyncExternalStore(
    (fn) => m.subscribe(fn),
    () => m.jobs,
    () => empty,
  );
}

export function useTray() {
  const t = tray();
  return useSyncExternalStore(
    (fn) => t.subscribe(fn),
    () => t.entries,
    () => none,
  );
}

const noDock = () => null;

const PHONE_BOTTOM: Record<Exclude<TrayPlace, "docked">, string> = {
  page: "max-md:bottom-[calc(var(--bottombar-height)+var(--safe-bottom))]",
  // The file viewer's phone action bar is 65 px plus the safe area.
  viewer: "max-md:bottom-[calc(65px+var(--safe-bottom))]",
  bare: "max-md:bottom-0 max-md:pb-safe",
};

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
  const liveJobs = useUploads();
  const liveEntries = useTray();
  const live = liveJobs.length > 0 || liveEntries.length > 0;
  const leaving = useLeave(live);
  // The last list stays on screen while the emptied tray leaves.
  const jobs = useKept(liveJobs, live);
  const entries = useKept(liveEntries, live);
  const m = uploads();
  const active = jobs.filter((j) => ["queued", "starting", "uploading"].includes(j.status));
  const t = tray();
  const narrow = useMediaQuery("(max-width: 767px)");
  const [fold, setFold] = useState<boolean | null>(null);
  const dock = useSyncExternalStore(watchTrayDock, trayDock, noDock);
  const place = trayPlace({ docked: !!dock, bottomBar, viewerBar });
  const docked = place === "docked";
  // With nothing uploading a phone shows the one-line header until it is opened, and so does an editor.
  const collapsed = fold ?? startsFolded({ place, narrow, uploads: jobs.length });
  const [asking, setAsking] = useState(false);
  const backToClose = useRef(false);
  const askId = useId();
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const seen = useRef(new Set<string>());
  const tweens = useRef<{ kill: () => void }[]>([]);
  const trayRef = useRef<HTMLElement>(null);
  const shown = live || leaving;
  // Undo takes its own button away, and the whole tray with it when that was the last row.
  const parkFocus = () => {
    if (jobs.length + entries.length < 2) return document.getElementById("main")?.focus({ preventScroll: true });
    trayRef.current?.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(listId)}"]`)?.focus();
  };

  useLayoutEffect(() => {
    const el = trayRef.current;
    // A docked tray is part of the editor's own layout, so nothing has to make room for it.
    if (!shown || !el || docked) return;
    const root = document.documentElement;
    const ro = new ResizeObserver(() => root.style.setProperty("--tray-height", `${el.offsetHeight}px`));
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--tray-height");
    };
  }, [shown, docked]);

  useEffect(() => {
    const next = t.nextLeave();
    if (next === undefined) return;
    const timer = window.setTimeout(() => t.sweep(), Math.max(0, next - Date.now()) + 50);
    return () => window.clearTimeout(timer);
  }, [t, entries]);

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
    if (conflictCount > lastConflicts.current) setFold(false);
    lastConflicts.current = conflictCount;
  }, [conflictCount]);

  const idKey = [...entries, ...jobs].map((j) => j.id).join("|");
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

  const offer = closeOffer({ folded: collapsed, statuses: jobs.map((j) => j.status), entries });
  const ask = asking && offer === "ask";
  useEffect(() => {
    if (ask || !backToClose.current) return;
    backToClose.current = false;
    trayRef.current?.querySelector<HTMLElement>("[data-tray-close]")?.focus();
  }, [ask]);
  const keepOpen = () => {
    backToClose.current = true;
    setAsking(false);
  };
  const close = () => {
    setAsking(false);
    m.clearFinished();
    t.clearFinished();
    document.getElementById("main")?.focus({ preventScroll: true });
  };

  const rate = useRef<{ at: number; bytes: number } | null>(null);
  const totalBytes = jobs.filter((j) => !["skipped", "cancelled"].includes(j.status)).reduce((a, j) => a + j.file.size, 0);
  const doneBytes = jobs.reduce((a, j) => a + (j.status === "done" ? j.file.size : j.loaded), 0);
  if (active.length && !rate.current) rate.current = { at: Date.now(), bytes: doneBytes };
  if (!active.length) rate.current = null;
  const elapsed = rate.current ? (Date.now() - rate.current.at) / 1000 : 0;
  const speed = rate.current && elapsed > 3 ? (doneBytes - rate.current.bytes) / elapsed : 0;
  const eta = speed > 0 ? Math.round((totalBytes - doneBytes) / speed / 60) : null;

  if (!shown) return null;
  const hasJobs = jobs.length > 0;
  const running = entries.filter((e) => e.state === "running").length;
  const said = entries.find((e) => e.announce && e.state !== "running");
  const conflicts = jobs.filter((j) => j.status === "conflict");
  const paused = jobs.some((j) => j.status === "paused");
  const failed = jobs.filter((j) => j.status === "error").length;
  const counted = jobs.filter((j) => !["skipped", "cancelled"].includes(j.status));
  const doneCount = counted.filter((j) => j.status === "done").length;
  const percent = totalBytes ? Math.floor((doneBytes / totalBytes) * 100) : 0;
  const allSent = !active.length && !conflicts.length && !paused && !failed && doneCount > 0;
  const folder = folderName(jobs);

  const stuck = entries.filter((e) => e.state === "failed").length;
  const title = trayHeading({ running: active.length + running, conflicts: conflicts.length, paused, failed: failed + stuck });
  const note = active.length
    ? `Uploading ${doneCount.toLocaleString("en-GB")} of ${counted.length.toLocaleString("en-GB")}${eta !== null ? ` · ${etaText(eta)}` : ""}`
    : !hasJobs
      ? entries[0] && entryText(entries[0])
      : allSent && folder
        ? `Sent to ${folder}`
        : failed
          ? `${plural(failed, "file")} didn't upload`
          : `${doneCount.toLocaleString("en-GB")} of ${counted.length.toLocaleString("en-GB")} sent`;
  const announce = active.length ? "Uploading files" : failed ? `Uploads finished. ${plural(failed, "file")} didn't upload` : allSent ? "All files sent" : title;
  const finished = entries.some((e) => e.state !== "running");

  const panel = (
    <aside
      ref={trayRef}
      aria-label="Uploads and background work"
      data-leaving={leaving ? "" : undefined}
      inert={leaving}
      className={cn(
        "flex flex-col overflow-hidden border border-line bg-surface text-body text-ink motion-safe:animate-rise-in motion-safe:data-[leaving]:animate-leave",
        place === "docked"
          ? "mt-4 rounded-[12px]"
          : cn(
              "fixed z-(--layer-tray) max-md:inset-x-0 max-md:rounded-t-[24px] max-md:border-x-0 max-md:border-b-0 max-md:shadow-[0_-12px_40px_rgba(20,27,43,.18)]",
              PHONE_BOTTOM[place],
              "md:right-5 md:bottom-[calc(20px+var(--safe-bottom))] md:max-w-[calc(100vw-40px)] md:rounded-[16px] md:shadow-xl",
              hasJobs ? "md:w-[420px]" : "md:w-[340px]",
              "lg:right-6 lg:bottom-[calc(24px+var(--safe-bottom))]",
            ),
      )}
    >
      {!docked && <span aria-hidden="true" className="mx-auto mt-2.5 mb-0.5 block h-[5px] w-10 rounded-[3px] bg-line-strong md:hidden" />}
      <div className={cn("flex items-center gap-3 px-4 py-3.5", !docked && "max-md:pt-2")}>
        {hasJobs ? (
          <ProgressRing value={percent} done={allSent} label={allSent ? "All files sent" : `Upload progress, ${percent}%`} />
        ) : (
          running ? (
            <WaitMark size={20} className="text-muted" />
          ) : (
            <Icon name={stuck ? "error" : "ok"} size={20} className={stuck ? "text-bad" : "text-ok"} />
          )
        )}
        <div className="min-w-0 flex-1">
          <b className="block font-semibold ellipsis">{title}</b>
          {note && <span className="block text-caption font-normal text-muted ellipsis">{note}</span>}
          {hasJobs && (
            <span className="sr-only" role="status">
              {announce}
            </span>
          )}
          <span className="sr-only" role="status">
            {said?.title}
          </span>
        </div>
        <IconButton
          icon="chev-d"
          label={collapsed ? "Show the list" : "Hide the list"}
          dense
          variant="ghost"
          aria-expanded={!collapsed}
          aria-controls={listId}
          onClick={() => (setAsking(false), setFold(!collapsed))}
          className={cn("transition-[rotate] duration-(--duration-quick) ease-move", collapsed && "rotate-180")}
        />
        {offer !== "none" && !ask && (
          <IconButton data-tray-close icon="close" label="Close" dense variant="ghost" onClick={() => (offer === "ask" ? setAsking(true) : close())} />
        )}
      </div>
      {ask && (
        <div
          role="group"
          aria-labelledby={askId}
          onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), keepOpen())}
          className="flex flex-wrap items-center gap-2 border-t border-line bg-warn-tint px-4 py-3"
        >
          <p id={askId} className="basis-full text-small font-semibold">
            Closing gives up Undo for {plural(undoPending(entries), "change")}.
          </p>
          <Button type="button" size="sm" autoFocus onClick={keepOpen}>
            Keep it open
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={close}>
            Close anyway
          </Button>
        </div>
      )}
      {hasJobs && (
        <div className="px-4 pb-3">
          <Progress value={percent} tone={failed && !active.length ? "bad" : "action"} label="All uploads" />
          <p className="mt-1.5 text-caption font-normal text-muted">
            {formatBytes(doneBytes)} of {formatBytes(totalBytes)}
          </p>
        </div>
      )}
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
            {entries.map((e) => (
              <TrayRow key={e.id} e={e} t={t} beforeUndo={parkFocus} />
            ))}
            {jobs.map((j) => (
              <UploadRow key={j.id} j={j} m={m} />
            ))}
          </ul>
          {(hasJobs || finished) && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-line px-4 py-2.5 text-caption font-normal text-muted">
              {hasJobs ? (
                <span className="flex min-w-0 flex-1 items-center gap-2 max-sm:basis-full">
                  <Icon name="shield-check" size={16} />
                  Straight to your storage · keep this tab open until it finishes
                </span>
              ) : (
                <span className="flex-1" />
              )}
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
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  m.clearFinished();
                  t.clearFinished();
                }}
              >
                Clear finished
              </Button>
            </div>
          )}
        </div>
      )}
    </aside>
  );
  return dock ? createPortal(panel, dock) : panel;
}
