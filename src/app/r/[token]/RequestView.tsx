"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { api, ApiError, errorText } from "@/client/api";
import { filesFromDrop, UploadManager, type UploadJob } from "@/client/uploader";
import { formatBytes, formatDay, formatWhen } from "@/client/format";
import { flyIn } from "@/client/motion-sharing";
import { Banner, Button, Field, FileName, fileKind, IconButton, Input, Lockup, Mascot, Spinner, cn, type MascotPose } from "@/components/ui";
import { PencilProgress } from "@/components/requests/PencilProgress";

type Info = {
  state: "ok" | "paused" | "ended" | "stopped" | "unknown";
  dreyName: string;
  ownerName: string | null;
  title?: string;
  message?: string | null;
  endsAt?: number;
  needsPassword?: boolean;
  unlocked?: boolean;
  askName?: boolean;
  askEmail?: boolean;
  maxFileBytes?: number | null;
  maxTotalBytes?: number | null;
  roomLeft?: number | null;
  visit?: { name: string | null; email: string | null; files: number; bytes: number } | null;
};

type Picked = { id: string; file: File; path: string };

const ACTIVE = ["queued", "starting", "uploading"];
const noJobs: UploadJob[] = [];

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

function Page({ children, width = "max-w-[600px]" }: { children: React.ReactNode; width?: string }) {
  return (
    <div className="paper-dots min-h-dvh">
      <header className="flex h-[72px] items-center px-8 max-sm:px-4">
        <Lockup height={30} />
      </header>
      <main className={cn("mx-auto px-6 pt-12 pb-16 max-sm:px-4 max-sm:pt-4 max-sm:pb-0", width)}>
        <div className="rounded-lg border border-line bg-surface p-7 shadow-md motion-safe:animate-rise-in max-sm:p-5">{children}</div>
      </main>
    </div>
  );
}

function Note({ pose, title, children }: { pose: MascotPose; title: string; children: React.ReactNode }) {
  return (
    <Page width="max-w-[480px]">
      <div className="flex flex-col items-center text-center">
        <Mascot pose={pose} size={96} drawKey={`request-${pose}`} />
        <h1 className="mt-2 text-h2 text-ink">{title}</h1>
        {children}
      </div>
    </Page>
  );
}

function sentSummary(jobs: UploadJob[]) {
  const done = jobs.filter((j) => j.status === "done");
  const photos = done.filter((j) => fileKind(j.file.name, j.file.type) === "image").length;
  const videos = done.filter((j) => fileKind(j.file.name, j.file.type) === "video").length;
  const other = done.length - photos - videos;
  const parts = [photos && plural(photos, "photo"), videos && plural(videos, "video"), other && plural(other, photos || videos ? "other file" : "file")].filter(
    Boolean,
  ) as string[];
  if (!parts.length) return "your files";
  const last = parts.pop()!;
  return `your ${parts.length ? `${parts.join(", ")} and ${last}` : last}`;
}

function jobError(j: UploadJob) {
  const text = j.error ?? "This file didn't arrive.";
  return text.startsWith("The connection to your storage dropped") ? "The connection dropped while sending this file." : text;
}

export function RequestView({ token }: { token: string }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [loadError, setLoadError] = useState("");
  const [loadCode, setLoadCode] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState("");
  const [picked, setPicked] = useState<Picked[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [fieldError, setFieldError] = useState<{ name?: string; email?: string; form?: string }>({});
  const [phase, setPhase] = useState<"pick" | "sending" | "done">("pick");
  const [starting, setStarting] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [dropping, setDropping] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const pickList = useRef<HTMLUListElement>(null);
  const chooseButton = useRef<HTMLButtonElement>(null);
  const flight = useRef<{ ids: string[]; from: { x: number; y: number } | null } | null>(null);
  const manager = useMemo(() => new UploadManager(`/requests/${encodeURIComponent(token)}`), [token]);
  const jobs = useSyncExternalStore(
    (fn) => manager.subscribe(fn),
    () => manager.jobs,
    () => noJobs,
  );

  const load = () => {
    setLoadError("");
    return api<Info>(`/requests/${encodeURIComponent(token)}`).then(
      (r) => {
        setInfo(r);
        if (r.visit) {
          setName((n) => n || r.visit?.name || "");
          setEmail((e) => e || r.visit?.email || "");
        }
      },
      (e) => {
        setLoadError(errorText(e));
        setLoadCode(e instanceof ApiError ? (e.code ?? "") : "");
      },
    );
  };

  useLayoutEffect(() => {
    const f = flight.current;
    const list = pickList.current;
    if (!f || !list) return;
    flight.current = null;
    const rows = f.ids.map((id) => list.querySelector(`[data-pick="${id}"]`)).filter((el): el is Element => !!el);
    const tl = flyIn(rows, f.from);
    return () => {
      tl?.progress(1).kill();
    };
  }, [picked]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const active = jobs.filter((j) => ACTIVE.includes(j.status));
  const failed = jobs.filter((j) => j.status === "error" || j.status === "cancelled" || j.status === "paused");
  const arrived = jobs.filter((j) => j.status === "done").length;

  useEffect(() => {
    for (const j of jobs) if (j.status === "conflict") manager.resolve(j.id, "keepBoth");
  }, [jobs, manager]);

  useEffect(() => {
    if (!sending()) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  });

  function sending() {
    return phase === "sending" && active.length > 0;
  }

  async function finish() {
    setFinishing(true);
    try {
      await api(`/requests/${encodeURIComponent(token)}/finish`, { body: {} });
    } catch {}
    setFinishing(false);
    setPhase("done");
  }

  useEffect(() => {
    if (phase === "sending" && jobs.length && !active.length && !failed.length && !finishing) void finish();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, jobs, active.length, failed.length]);

  if (loadError && !info && loadCode === "address_blocked") {
    return (
      <Note pose="guarding" title="This request isn't open to you">
        <p className="mt-2 text-body-lg text-muted">{loadError}</p>
      </Note>
    );
  }
  if (loadError && !info) {
    return (
      <Note pose="confused" title="Couldn't open this request">
        <p className="mt-2 text-body-lg text-muted">{loadError}</p>
        <Button variant="primary" size="lg" block icon="refresh" className="mt-5" type="button" onClick={() => void load()}>
          Try again
        </Button>
      </Note>
    );
  }
  if (!info) {
    return (
      <main className="grid min-h-dvh place-items-center">
        <Spinner size={24} label="Opening the request" />
      </main>
    );
  }

  const owner = info.ownerName ?? "The owner";
  const first = owner.split(" ")[0];

  if (info.state !== "ok") {
    const copy: Record<Exclude<Info["state"], "ok">, { pose: MascotPose; title: string; body: string }> = {
      unknown: { pose: "confused", title: "This request doesn't work", body: "Check that you copied the whole address." },
      paused: { pose: "sleeping", title: "This request is paused", body: `${owner} isn't taking files right now. Try again later, or ask them to turn it back on.` },
      ended: {
        pose: "goodbye",
        title: info.endsAt ? `This request ended on ${formatDay(info.endsAt)}` : "This request has ended",
        body: `${owner} isn't taking files here any more. Ask them for a new link.`,
      },
      stopped: { pose: "goodbye", title: "This request has been closed", body: `${owner} closed it. Ask them for a new link if you still have files to send.` },
    };
    const c = copy[info.state];
    return (
      <Note pose={c.pose} title={c.title}>
        <p className="mt-2 text-body-lg text-muted">{c.body}</p>
        {info.state === "paused" && (
          <Button size="lg" icon="refresh" className="mt-5" type="button" onClick={() => void load()}>
            Check again
          </Button>
        )}
        <p className="mt-5 text-small text-muted">{info.dreyName}</p>
      </Note>
    );
  }

  const endsAt = info.endsAt!;

  if (!info.unlocked) {
    return (
      <Note pose="locked" title="This request has a password">
        <p className="mt-1.5 text-body-lg text-muted">{owner} asked for files with a password. They can tell you what it is.</p>
        <form
          className="mt-5 flex w-full flex-col text-left"
          onSubmit={async (e) => {
            e.preventDefault();
            setUnlockError("");
            setUnlocking(true);
            try {
              await api(`/requests/${encodeURIComponent(token)}/unlock`, { body: { password } });
              await load();
            } catch (err) {
              setUnlockError(errorText(err));
            } finally {
              setUnlocking(false);
            }
          }}
        >
          <Field label="Password" error={unlockError || undefined}>
            <Input
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoFocus
              autoComplete="off"
              end={
                <IconButton
                  dense
                  variant="ghost"
                  icon={showPassword ? "eye-off" : "eye"}
                  label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword(!showPassword)}
                />
              }
            />
          </Field>
          <Button type="submit" variant="primary" size="lg" block loading={unlocking} className="mt-4">
            {unlocking ? "Opening" : "Open"}
          </Button>
        </form>
      </Note>
    );
  }

  if (phase === "pick" && info.roomLeft === 0) {
    return (
      <Note pose="sleeping" title="This request is full">
        <p className="mt-2 text-body-lg text-muted">
          {owner} has received all the files this request has room for. Ask them to make room if you still have files to send.
        </p>
        <Button size="lg" icon="refresh" className="mt-5" type="button" onClick={() => void load()}>
          Check again
        </Button>
        <p className="mt-5 text-small text-muted">{info.dreyName}</p>
      </Note>
    );
  }

  if (phase === "done") {
    const shown = name.trim() || info.visit?.name;
    return (
      <Page width="max-w-[480px]">
        <div className="flex flex-col items-center text-center">
          <Mascot pose="celebrating" size={130} hop />
          <h1 className="mt-1.5 font-hand text-display text-ink">{shown ? `Thank you, ${shown.split(" ")[0]}!` : "Thank you!"}</h1>
          <p className="mt-2 text-body-lg text-muted">
            {first} now has {sentSummary(jobs)}. You can close this page.
          </p>
          <Button
            size="lg"
            icon="upload"
            className="mt-[18px]"
            type="button"
            onClick={() => {
              manager.clearFinished();
              setPicked([]);
              setPhase("pick");
              void load();
            }}
          >
            Send more
          </Button>
        </div>
      </Page>
    );
  }

  const limit = info.maxFileBytes ?? null;
  const room = info.roomLeft ?? null;
  const overLimit = (f: File) => !!limit && f.size > limit;
  const noRoom = new Set<string>();
  let planned = 0;
  for (const p of picked) {
    if (overLimit(p.file)) continue;
    if (room !== null && planned + p.file.size > room) noRoom.add(p.id);
    else planned += p.file.size;
  }
  const ready = picked.filter((p) => !overLimit(p.file) && !noRoom.has(p.id));
  const tooBig = picked.length - ready.length;

  const addPicked = (files: { file: File; path?: string }[], from: { x: number; y: number } | null) => {
    if (phase !== "pick" || !files.length) return;
    setFieldError((e) => ({ ...e, form: undefined }));
    const added = files.map((f) => ({ id: Math.random().toString(36).slice(2), file: f.file, path: f.path || f.file.name }));
    flight.current = { ids: added.map((a) => a.id), from };
    setPicked((list) => [...list, ...added]);
  };

  const buttonCentre = () => {
    const b = chooseButton.current?.getBoundingClientRect();
    return b ? { x: b.left + b.width / 2, y: b.top + b.height / 2 } : null;
  };

  async function send() {
    setFieldError({});
    if (!ready.length) {
      setFieldError({
        form: !picked.length
          ? "Add at least one file first."
          : room !== null && noRoom.size
            ? room > 0
              ? `These files don't fit in the ${formatBytes(room)} of room left. Remove some, or add smaller ones.`
              : `This request is full. Ask ${first} to make room for more.`
            : "Every file here is over the size limit. Remove them and add smaller ones.",
      });
      return;
    }
    if (info!.askName && !name.trim()) {
      setFieldError({ name: `Add your name so ${first} knows who sent the files.` });
      nameInput.current?.focus();
      return;
    }
    if (info!.askEmail && !email.trim()) {
      setFieldError({ email: `Add your email so ${first} can write back.` });
      return;
    }
    setStarting(true);
    try {
      await api(`/requests/${encodeURIComponent(token)}/visit`, { body: { name, email } });
      manager.add(
        ready.map((p) => ({ file: p.file, path: p.path })),
        0,
        "",
      );
      setPicked([]);
      setPhase("sending");
    } catch (err) {
      if (err instanceof ApiError && err.code === "name_required") setFieldError({ name: err.message });
      else if (err instanceof ApiError && /email/i.test(err.message)) setFieldError({ email: err.message });
      else if (err instanceof ApiError && (err.status === 410 || err.status === 403)) await load();
      else setFieldError({ form: errorText(err) });
    } finally {
      setStarting(false);
    }
  }

  const totalBytes = jobs.reduce((n, j) => n + j.file.size, 0);
  const loadedBytes = jobs.reduce((n, j) => n + (j.status === "done" ? j.file.size : j.loaded), 0);
  const settled = phase === "sending" && !active.length;
  const fileWord = ready.length === 1 ? "file" : "files";

  return (
    <Page>
      <p className="text-label tracking-[0.06em] text-muted uppercase">File request from {owner}</p>
      <h1 className="mt-1.5 text-h2 text-ink">{info.title}</h1>
      {info.message && <p className="mt-2 text-body-lg whitespace-pre-line text-muted">{info.message}</p>}

      {phase === "pick" && (
        <div
          className={cn(
            "paper-dots mt-[18px] rounded-[16px] border-2 border-dashed p-8 text-center transition-colors duration-(--duration-quick) ease-drey max-sm:p-5",
            dropping ? "border-link bg-selected" : "border-line-strong",
          )}
          onDragOver={(e) => {
            e.preventDefault();
            setDropping(true);
          }}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) setDropping(false);
          }}
          onDrop={async (e) => {
            e.preventDefault();
            setDropping(false);
            const at = { x: e.clientX, y: e.clientY };
            addPicked(await filesFromDrop(e.dataTransfer), at);
          }}
        >
          <div className="flex justify-center">
            <Mascot pose="carrying" size={90} drawKey="request-drop" />
          </div>
          <p className="text-h3 text-ink">Drop your photos and videos here</p>
          <p className="mt-0.5 text-small text-muted">
            {limit ? `Any number, up to ${formatBytes(limit)} each. Full quality.` : "Any size, any number. Full quality."}
            {room !== null && ` Room for ${formatBytes(room)} more.`}
          </p>
          <Button ref={chooseButton} type="button" icon="upload" className="mt-3" onClick={() => fileInput.current?.click()}>
            Choose files
          </Button>
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              addPicked(
                [...(e.target.files ?? [])].map((file) => ({ file })),
                buttonCentre(),
              );
              e.target.value = "";
            }}
          />
        </div>
      )}

      {phase === "pick" && picked.length > 0 && (
        <ul ref={pickList} className="m-0 mt-4 flex list-none flex-col p-0" aria-label="Files to send">
          {picked.map((p) => (
            <li key={p.id} data-pick={p.id} className="flex items-center gap-3 border-t border-line py-2 first:border-t-0">
              <div className="min-w-0 flex-1">
                <FileName name={p.path} sub={formatBytes(p.file.size)} />
                {overLimit(p.file) && <p className="mt-0.5 pl-12 text-small text-bad">Over the {formatBytes(limit)} limit, so it won&apos;t be sent.</p>}
                {noRoom.has(p.id) && <p className="mt-0.5 pl-12 text-small text-bad">Doesn&apos;t fit in the room left, so it won&apos;t be sent.</p>}
              </div>
              <IconButton dense variant="ghost" icon="close" label={`Remove ${p.path}`} onClick={() => setPicked((l) => l.filter((x) => x.id !== p.id))} />
            </li>
          ))}
        </ul>
      )}

      {phase === "sending" && (
        <div className="mt-[18px]">
          <div className="flex items-baseline justify-between gap-3 text-small">
            <span className="font-semibold text-ink" aria-live="polite">
              {settled ? `${plural(arrived, "file")} arrived` : `Sending ${Math.min(arrived + 1, jobs.length)} of ${jobs.length}`}
            </span>
            <span className="text-muted tnum">
              {formatBytes(loadedBytes)} of {formatBytes(totalBytes)}
            </span>
          </div>
          <PencilProgress
            className="mt-2"
            value={totalBytes ? (loadedBytes / totalBytes) * 100 : 0}
            tone={failed.length && settled ? "bad" : settled ? "ok" : "action"}
            label="Sending progress"
          />
          <ul className="m-0 mt-3 flex max-h-[360px] list-none flex-col overflow-y-auto p-0" aria-label="Files being sent">
            {jobs.map((j) => (
              <li key={j.id} className="border-t border-line py-2 first:border-t-0 motion-safe:animate-rise-in">
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <FileName
                      name={j.path}
                      sub={j.status === "done" ? `${formatBytes(j.file.size)} · Arrived` : j.status === "queued" ? `${formatBytes(j.file.size)} · Waiting` : formatBytes(j.file.size)}
                    />
                  </div>
                  {(j.status === "error" || j.status === "cancelled" || j.status === "paused") && (
                    <Button size="sm" type="button" icon="refresh" onClick={() => manager.retryJob(j.id)}>
                      Retry
                    </Button>
                  )}
                  {ACTIVE.includes(j.status) && <IconButton dense variant="ghost" icon="close" label={`Stop sending ${j.path}`} onClick={() => manager.cancel(j.id)} />}
                </div>
                {(j.status === "uploading" || j.status === "starting") && (
                  <PencilProgress className="mt-1.5 ml-12" value={j.file.size ? (j.loaded / j.file.size) * 100 : null} label={`Sending ${j.path}`} />
                )}
                {j.status === "error" && <p className="mt-1 pl-12 text-small text-bad">{jobError(j)}</p>}
                {j.status === "cancelled" && <p className="mt-1 pl-12 text-small text-muted">Stopped. Retry to send it after all.</p>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {phase === "pick" && (
        <div className="mt-4 flex flex-col gap-3 empty:hidden">
          {info.askName && (
            <Field label="Your name" error={fieldError.name}>
              <Input
                ref={nameInput}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={`So ${first} knows who sent them`}
                autoComplete="name"
                maxLength={80}
                required
              />
            </Field>
          )}
          {info.askEmail && (
            <Field label="Your email" error={fieldError.email} hint={`So ${first} can write back.`}>
              <Input type="email" icon="mail" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
            </Field>
          )}
        </div>
      )}

      {fieldError.form && (
        <Banner tone="bad" className="mt-4">
          {fieldError.form}
        </Banner>
      )}
      {settled && failed.length > 0 && (
        <Banner
          tone="bad"
          className="mt-4"
          title={`${plural(failed.length, "file")} didn't arrive`}
          action={
            <Button size="sm" type="button" variant="ghost" loading={finishing} onClick={() => void finish()}>
              Finish without {failed.length === 1 ? "it" : "them"}
            </Button>
          }
        >
          Try sending {failed.length === 1 ? "it" : "them"} again. Files that arrived are safe with {first}.
        </Banner>
      )}

      <div className="max-sm:sticky max-sm:bottom-0 max-sm:-mx-5 max-sm:mt-4 max-sm:border-t max-sm:border-line max-sm:bg-surface max-sm:px-5 max-sm:pt-3 max-sm:pb-[calc(12px+var(--safe-bottom))]">
        {phase === "pick" ? (
          <Button variant="primary" size="lg" block icon="send" className="sm:mt-4" type="button" loading={starting} onClick={() => void send()}>
            {starting ? "Starting" : `Send ${ready.length} ${fileWord}`}
          </Button>
        ) : settled && failed.length ? (
          <Button variant="primary" size="lg" block icon="refresh" className="sm:mt-4" type="button" onClick={() => failed.forEach((j) => manager.retryJob(j.id))}>
            Send {failed.length === 1 ? "it" : "them"} again
          </Button>
        ) : (
          <Button variant="primary" size="lg" block className="sm:mt-4" type="button" loading>
            {finishing ? "Finishing" : "Sending"}
          </Button>
        )}
        <p className="mt-2.5 text-center text-caption font-normal text-muted">
          You won&apos;t see other people&apos;s files.{" "}
          {phase === "pick" && tooBig > 0 ? `${plural(tooBig, "file")} that ${tooBig === 1 ? "doesn't" : "don't"} fit will be left out. ` : ""}
          Open until {formatWhen(endsAt, { style: "sentence" })}.
        </p>
      </div>
    </Page>
  );
}
