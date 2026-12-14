"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, api, errorText } from "@/client/api";
import { folderHref, formatBytes } from "@/client/format";
import { Banner, Button, Field, InlinePanel, Input, Progress, RadioGroup, Spinner } from "@/components/ui";
import type { Detail } from "./detail";

type OnClash = "keepBoth" | "skip" | "replace";
type Skip = { path: string; reason: string };
type Job = {
  id: string;
  dest: string;
  onClash: OnClash;
  state: "running" | "done" | "failed" | "cancelled" | "stopped";
  totalFiles: number;
  totalBytes: number;
  doneFiles: number;
  doneBytes: number;
  skipped: number;
  renamed: number;
  skippedList: Skip[];
  current: string | null;
  error: string | null;
};
type Plan = {
  dest: string;
  suggested: boolean;
  files: number;
  folders: number;
  bytes: number;
  clashes: number;
  skipped: number;
  skippedReasons: Record<string, number>;
  can: { upload: boolean; replace: boolean };
  job: Job | null;
};

const REASON: Record<string, [string, string]> = {
  system: ["system file", "system files"],
  unsafe: ["file with an unsafe path", "files with unsafe paths"],
  name: ["name Drey can’t use", "names Drey can’t use"],
  encrypted: ["file protected with a password", "files protected with a password"],
  unsupported: ["file packed in a way Drey can’t open", "files packed in a way Drey can’t open"],
  exists: ["file already there", "files already there"],
  locked: ["locked file", "locked files"],
  damaged: ["damaged file", "damaged files"],
};

const count = (n: number, one: string, many: string) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const reasonText = (r: Record<string, number>) =>
  Object.entries(r)
    .map(([k, n]) => count(n, ...(REASON[k] ?? ["file", "files"])))
    .join(", ");
const folderName = (dest: string) => dest.replace(/\/$/, "").split("/").pop() || "the top level";

export function ZipUnpack({ d, intro, folderLink = folderHref }: { d: Detail; intro: React.ReactNode; folderLink?: (bucketName: string, prefix: string) => string }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [planError, setPlanError] = useState<ApiError | Error | null>(null);
  const [open, setOpen] = useState(false);
  const [dest, setDest] = useState("");
  const [onClash, setOnClash] = useState<OnClash>("keepBoth");
  const [checking, setChecking] = useState(false);
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const checkedFor = useRef("");
  const suggestion = useRef("");
  const [job, setJob] = useState<Job | null>(null);
  const [showSkipped, setShowSkipped] = useState(false);
  const [planAttempt, setPlanAttempt] = useState(0);
  const wasRunning = useRef(false);
  const destInput = useRef<HTMLInputElement>(null);
  const base = `/zip/unpack/plan?bucket=${d.bucket.id}&key=${encodeURIComponent(d.key)}`;

  useEffect(() => {
    let live = true;
    api<Plan>(base).then(
      (p) => {
        if (!live) return;
        setPlan(p);
        setDest(p.dest);
        checkedFor.current = p.dest;
        suggestion.current = p.dest;
        if (p.job && (p.job.state === "running" || p.job.state === "stopped")) setJob(p.job);
      },
      (e) => live && setPlanError(e),
    );
    return () => {
      live = false;
    };
  }, [base, planAttempt]);

  useEffect(() => {
    if (!open || dest === checkedFor.current) return;
    let live = true;
    setChecking(true);
    const t = window.setTimeout(() => {
      api<Plan>(`${base}&dest=${encodeURIComponent(dest)}`)
        .then(
          (p) => {
            if (!live) return;
            checkedFor.current = dest;
            setPlan((cur) => (cur ? { ...p, job: cur.job } : p));
            setCheckError(null);
          },
          (e) => live && setCheckError(errorText(e)),
        )
        .finally(() => live && setChecking(false));
    }, 400);
    return () => {
      live = false;
      window.clearTimeout(t);
      setChecking(false);
    };
  }, [dest, open, base]);

  const running = job?.state === "running";
  // A finished job made new files, so the suggested folder and clash counts need a fresh look.
  useEffect(() => {
    if (wasRunning.current && !running) setPlanAttempt((n) => n + 1);
    wasRunning.current = running;
  }, [running]);
  useEffect(() => {
    if (!running || !job) return;
    let live = true;
    const t = window.setTimeout(() => {
      api<{ job: Job }>(`/zip/unpack/${job.id}`).then(
        (r) => live && setJob(r.job),
        () => live && setJob((j) => (j ? { ...j } : j)),
      );
    }, 900);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [running, job]);

  const start = async (opts?: { dest: string; onClash: OnClash }) => {
    setStarting(true);
    setStartError(null);
    try {
      const r = await api<{ job: Job }>("/zip/unpack", { body: { bucket: d.bucket.id, key: d.key, dest: opts?.dest ?? dest, onClash: opts?.onClash ?? onClash } });
      setJob(r.job);
      setOpen(false);
      setShowSkipped(false);
    } catch (err) {
      setStartError(errorText(err));
      if (opts) setOpen(true);
    } finally {
      setStarting(false);
    }
  };

  const cancel = async () => {
    if (!job || stopping) return;
    setStopping(true);
    try {
      const r = await api<{ job: Job }>(`/zip/unpack/${job.id}/cancel`, { body: {} });
      setJob({ ...r.job, state: "running" });
    } catch (err) {
      setStartError(errorText(err));
    } finally {
      setStopping(false);
    }
  };

  const unavailable = planError instanceof ApiError && ["zip_bomb", "unpack_too_big", "unpack_too_many"].includes(planError.code ?? "") ? planError.message : null;
  const canStart = !!plan?.can.upload && (plan.files > 0 || plan.folders > 0);
  const showStart = canStart && !open && !running;
  const pct = job && job.totalBytes ? Math.round((job.doneBytes / job.totalBytes) * 100) : job && job.totalFiles ? Math.round((job.doneFiles / job.totalFiles) * 100) : 0;
  const openFolder = job ? (
    <Button size="sm" icon="folder-open" href={folderLink(d.bucket.name, job.dest)}>
      Open {folderName(job.dest)}
    </Button>
  ) : null;

  const summary = job && (job.renamed > 0 || job.skipped > 0) && (
    <>
      {[job.renamed ? `${count(job.renamed, "file was", "files were")} renamed because the name was taken` : null, job.skipped ? `${count(job.skipped, "file was", "files were")} left out` : null]
        .filter(Boolean)
        .join(". ")}
      .{" "}
      {job.skippedList.length > 0 && (
        <button type="button" className="hit-area relative rounded-xs text-link underline underline-offset-3" aria-expanded={showSkipped} onClick={() => setShowSkipped((s) => !s)}>
          {showSkipped ? "Hide the list" : "See which"}
        </button>
      )}
    </>
  );

  return (
    <div className="flex flex-col gap-3">
      <Banner
        tone="info"
        icon="archive"
        action={
          showStart ? (
            <Button size="sm" variant="primary" type="button" onClick={() => (setOpen(true), setStartError(null), requestAnimationFrame(() => destInput.current?.focus()))}>
              Unpack into a folder
            </Button>
          ) : undefined
        }
      >
        {intro}
      </Banner>

      {unavailable && (
        <Banner tone="warn" title="Drey won’t unpack this zip">
          {unavailable} You can still look inside and save single files.
        </Banner>
      )}

      {open && plan && (
        <InlinePanel
          title="Unpack into a folder"
          description="Each file is copied from the zip straight into your storage. The zip itself stays as it is."
          icon="folder-plus"
          onClose={() => setOpen(false)}
          footer={
            <>
              <Button type="button" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="button" variant="primary" icon="folder-plus" loading={starting} disabled={checking || !canStart || !!checkError} onClick={() => void start()}>
                {starting ? "Starting" : plan.files ? `Unpack ${count(plan.files, "file", "files")}` : `Make ${count(plan.folders, "folder", "folders")}`}
              </Button>
            </>
          }
        >
          <div className="mt-4 flex max-w-[560px] flex-col gap-4">
            <Field
              label="Folder"
              hint="A path in your storage. Drey makes the folder if it isn’t there yet."
              error={checkError ?? undefined}
              fix={
                checkError && suggestion.current ? (
                  <Button type="button" size="sm" variant="ghost" onClick={() => (setDest(suggestion.current), setCheckError(null), destInput.current?.focus())}>
                    Use a new folder
                  </Button>
                ) : undefined
              }
            >
              <Input ref={destInput} inputClassName="font-mono" value={dest} onChange={(e) => (setDest(e.target.value), setCheckError(null), setStartError(null))} end={checking ? <Spinner size={16} label="Checking the folder" /> : undefined} />
            </Field>
            {plan.clashes > 0 && !checking && (
              <RadioGroup<OnClash>
                label={`${count(plan.clashes, "file is", "files are")} already in that folder. For those:`}
                value={onClash}
                onValueChange={setOnClash}
                options={[
                  { value: "keepBoth", label: "Keep both", description: "The unpacked copy gets a number, like notes (1).txt." },
                  { value: "skip", label: "Skip them", description: "What’s there now stays as it is." },
                  {
                    value: "replace",
                    label: "Replace them",
                    description: plan.can.replace ? "The unpacked copy takes its place. Older versions stay if your storage keeps them." : "Your role can add files here but not replace them.",
                    disabled: !plan.can.replace,
                  },
                ]}
              />
            )}
            {startError && <Banner tone="bad">{startError}</Banner>}
            <p className="text-small text-muted" aria-live="polite">
              {checking
                ? "Checking that folder…"
                : `Adds ${plan.files ? `${count(plan.files, "file", "files")} (${formatBytes(plan.bytes)})` : count(plan.folders, "empty folder", "empty folders")} to ${dest.trim() || "the top level of " + d.bucket.name}.${plan.skipped ? ` Leaves out ${reasonText(plan.skippedReasons)}.` : ""}`}
            </p>
          </div>
        </InlinePanel>
      )}

      {job?.state === "running" && (
        <section aria-label="Unpacking" className="rounded-lg border border-line bg-surface p-4 motion-safe:animate-rise-in">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-ink">Unpacking into {folderName(job.dest)}</p>
              <p className="mt-0.5 text-small text-muted tnum" aria-live="polite">
                {job.doneFiles.toLocaleString("en-GB")} of {count(job.totalFiles, "file", "files")} · {formatBytes(job.doneBytes)} of {formatBytes(job.totalBytes)}
              </p>
            </div>
            <Button type="button" size="sm" variant="ghost" loading={stopping} onClick={() => void cancel()}>
              {stopping ? "Stopping" : "Stop"}
            </Button>
          </div>
          <Progress value={pct} label="Unpacking progress" className="mt-3" />
          {job.current && <p className="mt-2 ellipsis font-mono text-caption text-muted">{job.current}</p>}
        </section>
      )}

      {startError && !open && (
        <Banner tone="bad" onDismiss={() => setStartError(null)}>
          {startError}
        </Banner>
      )}

      {job?.state === "done" && (
        <Banner tone="ok" title={`Unpacked ${count(job.doneFiles, "file", "files")} into ${folderName(job.dest)}`} action={openFolder} onDismiss={() => setJob(null)}>
          {summary || "Everything in the zip is now in that folder."}
        </Banner>
      )}

      {job?.state === "cancelled" && (
        <Banner tone="neutral" title="Unpacking stopped" action={openFolder} onDismiss={() => setJob(null)}>
          {`Stopped after ${count(job.doneFiles, "file", "files")}. Those stay in ${job.dest || d.bucket.name}.`}
        </Banner>
      )}

      {(job?.state === "failed" || job?.state === "stopped") && (
        <Banner
          tone={job.state === "failed" ? "bad" : "warn"}
          title={job.state === "failed" ? "Unpacking didn’t finish" : "Unpacking stopped when Drey restarted"}
          action={
            <Button size="sm" icon="refresh" loading={starting} onClick={() => void start({ dest: job.dest, onClash: job.onClash === "replace" ? "replace" : "skip" })}>
              Finish unpacking
            </Button>
          }
          onDismiss={() => setJob(null)}
        >
          {`${job.error ? `${job.error} ` : ""}${count(job.doneFiles, "file", "files")} of ${job.totalFiles.toLocaleString("en-GB")} made it into ${job.dest || d.bucket.name}.${job.onClash === "replace" ? "" : " Finishing skips the ones already there."}`}
        </Banner>
      )}

      {showSkipped && job && job.skippedList.length > 0 && (
        <ul aria-label="Left out" className="m-0 flex list-none flex-col rounded-lg border border-line bg-surface p-0 text-small">
          {job.skippedList.map((s) => (
            <li key={s.path} className="flex items-center gap-3 border-t border-line px-4 py-2 first:border-t-0">
              <span className="min-w-0 flex-1 ellipsis font-mono text-ink">{s.path}</span>
              <span className="shrink-0 text-muted">{REASON[s.reason]?.[0] ?? "left out"}</span>
            </li>
          ))}
          {job.skipped > job.skippedList.length && <li className="border-t border-line px-4 py-2 text-muted">{`And ${count(job.skipped - job.skippedList.length, "more", "more")}.`}</li>}
        </ul>
      )}
    </div>
  );
}
