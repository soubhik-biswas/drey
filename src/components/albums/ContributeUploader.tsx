"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { api, errorText } from "@/client/api";
import { filesFromDrop, UploadManager, type UploadJob } from "@/client/uploader";
import { formatBytes } from "@/client/format";
import { Banner, Button, Field, FileName, IconButton, InlinePanel, Input, Progress, Textarea, buttonClass, cn, fileKind, toast } from "@/components/ui";

const ACTIVE = ["queued", "starting", "uploading"];
const noJobs: UploadJob[] = [];
const NOTE_MAX = 280;

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const isMedia = (f: File) => {
  const k = fileKind(f.name, f.type);
  return k === "image" || k === "video";
};

function jobError(j: UploadJob) {
  const text = j.error ?? "This file didn’t arrive.";
  return text.startsWith("The connection to your storage dropped") ? "The connection dropped while adding this file." : text;
}

export function ContributeUploader({
  base,
  albumName,
  me,
  onJoined,
  onAdded,
  onClose,
}: {
  base: string;
  albumName: string;
  me?: { name: string } | null;
  onJoined?: (name: string) => void;
  onAdded: () => void;
  onClose: () => void;
}) {
  const needsName = me === null;
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState("");
  const [joining, setJoining] = useState(false);
  const [note, setNote] = useState("");
  const [skipped, setSkipped] = useState(0);
  const [dropping, setDropping] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const refresh = useRef<ReturnType<typeof setTimeout> | null>(null);
  const manager = useMemo(() => new UploadManager(base), [base]);
  const jobs = useSyncExternalStore(
    (fn) => manager.subscribe(fn),
    () => manager.jobs,
    () => noJobs,
  );

  useEffect(() => {
    const off = manager.onDone(() => {
      if (refresh.current) return;
      refresh.current = setTimeout(() => {
        refresh.current = null;
        onAdded();
      }, 1200);
    });
    return () => void off();
  }, [manager, onAdded]);

  useEffect(
    () => () => {
      if (refresh.current) clearTimeout(refresh.current);
    },
    [],
  );

  const active = jobs.filter((j) => ACTIVE.includes(j.status));
  const failed = jobs.filter((j) => j.status === "error" || j.status === "cancelled" || j.status === "paused");
  const done = jobs.filter((j) => j.status === "done").length;
  const totalBytes = jobs.reduce((n, j) => n + j.file.size, 0);
  const loadedBytes = jobs.reduce((n, j) => n + (j.status === "done" ? j.file.size : j.loaded), 0);

  useEffect(() => {
    for (const j of jobs) if (j.status === "conflict") manager.resolve(j.id, "keepBoth");
  }, [jobs, manager]);

  useEffect(() => {
    if (!active.length) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active.length]);

  function add(files: { file: File; path?: string }[]) {
    const media = files.filter((f) => isMedia(f.file));
    setSkipped(files.length - media.length);
    if (media.length) manager.add(media.map((f) => ({ file: f.file, path: f.file.name })), 0, "");
  }

  async function join(e: React.FormEvent) {
    e.preventDefault();
    setJoining(true);
    setNameError("");
    try {
      const r = await api<{ me: { name: string } }>(`${base}/join`, { body: { name } });
      onJoined?.(r.me.name);
    } catch (err) {
      setNameError(errorText(err));
    } finally {
      setJoining(false);
    }
  }

  async function finish() {
    setFinishing(true);
    setFinishError("");
    try {
      const r = await api<{ added: number }>(`${base}/finish`, { body: { note } });
      onAdded();
      if (r.added || done) toast.ok(`Added ${plural(r.added || done, "photo")} to ${albumName}`, { description: "Everyone with the album sees them now." });
      manager.clearFinished();
      onClose();
    } catch (err) {
      setFinishError(errorText(err));
    } finally {
      setFinishing(false);
    }
  }

  const status = active.length
    ? `Adding ${Math.min(done + 1, jobs.length).toLocaleString("en-GB")} of ${plural(jobs.length, "file")}`
    : done
      ? `${plural(done, "file")} added${failed.length ? `, ${failed.length.toLocaleString("en-GB")} didn’t arrive` : ""}`
      : "";

  return (
    <InlinePanel
      title={`Add photos to “${albumName}”`}
      description="They go into the owner’s storage and show up in the album straight away, with your name on them."
      icon="upload"
      onClose={active.length ? undefined : onClose}
      className="mb-5"
    >
      {needsName ? (
        <form onSubmit={join} className="flex items-end gap-2 max-sm:flex-col max-sm:items-stretch">
          <Field label="Your name" hint="Everyone with the album sees it next to your photos." error={nameError || undefined} className="min-w-0 flex-1">
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required autoComplete="name" autoFocus />
          </Field>
          <Button type="submit" variant="primary" loading={joining}>
            Continue
          </Button>
        </form>
      ) : (
        <>
          <label
            onDragOver={(e) => (e.preventDefault(), setDropping(true))}
            onDragLeave={() => setDropping(false)}
            onDrop={async (e) => {
              e.preventDefault();
              setDropping(false);
              add(await filesFromDrop(e.dataTransfer));
            }}
            className={cn(
              "flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed has-[input:focus-visible]:focus-ring px-6 py-8 text-center transition-colors duration-(--duration-quick) ease-drey max-sm:py-6",
              dropping ? "border-link bg-selected" : "border-line-strong",
            )}
          >
            <span className="text-body-lg font-semibold text-ink max-sm:hidden">Drop photos and videos here</span>
            <span className={buttonClass({ variant: jobs.length ? "default" : "primary", className: "cursor-pointer" })}>Choose photos and videos</span>
            <span className="text-small text-muted">Only photos and videos go in an album. Each file can be up to 20 GB.</span>
            <input
              ref={input}
              type="file"
              multiple
              accept="image/*,video/*"
              className="sr-only"
              onChange={(e) => {
                add([...(e.target.files ?? [])].map((file) => ({ file })));
                e.target.value = "";
              }}
            />
          </label>

          {skipped > 0 && (
            <Banner tone="warn" className="mt-3" onDismiss={() => setSkipped(0)}>
              Skipped {plural(skipped, "file")} that {skipped === 1 ? "isn’t a photo or video" : "aren’t photos or videos"}.
            </Banner>
          )}

          {jobs.length > 0 && (
            <div className="mt-4">
              <p className="text-small font-semibold text-ink" aria-live="polite">
                {status}
              </p>
              <Progress className="mt-2" value={totalBytes ? (loadedBytes / totalBytes) * 100 : 0} tone={failed.length && !active.length ? "bad" : "action"} label="Adding progress" />
              <ul className="mt-3 flex max-h-[min(320px,40dvh)] flex-col gap-2 overflow-y-auto">
                {jobs.map((j) => {
                  const bad = j.status === "error" || j.status === "cancelled" || j.status === "paused";
                  return (
                    <li key={j.id} className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <FileName name={j.path} sub={bad ? jobError(j) : j.status === "done" ? `Added · ${formatBytes(j.file.size)}` : formatBytes(j.file.size)} />
                        {ACTIVE.includes(j.status) && <Progress className="mt-1.5 ml-12" value={j.file.size ? (j.loaded / j.file.size) * 100 : null} label={`Adding ${j.path}`} />}
                      </div>
                      {bad && <IconButton icon="refresh" label={`Try ${j.path} again`} dense variant="outline" onClick={() => manager.retryJob(j.id)} />}
                      {ACTIVE.includes(j.status) && <IconButton icon="close" label={`Stop adding ${j.path}`} dense variant="ghost" onClick={() => manager.cancel(j.id)} />}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {jobs.length > 0 && (
            <Field label="Say something about them" optional hint={`${(NOTE_MAX - note.length).toLocaleString("en-GB")} characters left`} className="mt-4">
              <Textarea rows={2} maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} placeholder="The bidaai ones!" />
            </Field>
          )}

          {finishError && (
            <Banner tone="bad" className="mt-3" action={<Button size="sm" icon="refresh" onClick={() => void finish()}>Try again</Button>}>
              {finishError}
            </Banner>
          )}

          {jobs.length > 0 && (
            <div className="mt-4 flex justify-end gap-2 max-sm:flex-col-reverse max-sm:items-stretch">
              {failed.length > 0 && !active.length && (
                <Button icon="refresh" onClick={() => failed.forEach((j) => manager.retryJob(j.id))}>
                  Try the rest again
                </Button>
              )}
              <Button variant="primary" icon="check" loading={finishing} disabled={active.length > 0 || !done} onClick={() => void finish()}>
                {active.length ? "Adding" : "Done"}
              </Button>
            </div>
          )}
        </>
      )}
    </InlinePanel>
  );
}
