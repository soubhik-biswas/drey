"use client";

import { useEffect, useRef, useState } from "react";
import { apiUrl, errorText } from "@/client/api";
import { formatBytes, formatDay, formatShortDate } from "@/client/format";
import { Banner, Button, Card, Icon, IconButton, Mascot, Spinner, StatusMark, fileKind } from "@/components/ui";
import { storageState } from "@/components/library/util";
import { type Detail, clock, extensionOf, kindLabel, whereLabel } from "./detail";

export const TEXT_LIMIT = 2 * 1024 ** 2;

export function ImagePreview({ d, onFail }: { d: Detail; onFail: () => void }) {
  const [src, setSrc] = useState(d.previewable ? apiUrl("/preview", { bucket: d.bucket.id, key: d.key }) : d.viewUrl!);
  useEffect(() => setSrc(d.previewable ? apiUrl("/preview", { bucket: d.bucket.id, key: d.key }) : d.viewUrl!), [d]);
  const usingPreview = src !== d.viewUrl;
  return (
    <figure className="m-0 flex h-full min-h-0 w-full flex-col items-center justify-center gap-3">
      <img
        className="min-h-0 max-w-full flex-initial rounded-sm object-contain max-md:rounded-none"
        src={src}
        alt={d.name}
        onError={() => (usingPreview ? setSrc(d.viewUrl!) : onFail())}
      />
      {usingPreview && (
        <figcaption className="px-4 text-center text-caption text-muted">You’re seeing a resized copy. Download gets the full-size original.</figcaption>
      )}
    </figure>
  );
}

export function VideoPreview({ url, onFail }: { url: string; onFail: () => void }) {
  return (
    <figure className="m-0 flex h-full min-h-0 w-full flex-col items-center justify-center gap-3">
      <video
        className="min-h-0 max-w-full flex-initial rounded-lg bg-[#0F131A] max-md:rounded-none"
        src={url}
        controls
        playsInline
        preload="metadata"
        onError={onFail}
      >
        Your browser can’t play this video. Download it instead.
      </video>
      <figcaption className="max-w-[560px] px-4 text-center text-small text-muted">
        Plays straight from your storage. Jumping ahead only loads the part you need.
        <span className="mt-1 block">
          <strong className="font-semibold text-ink">Won’t play?</strong> Some formats, like HEVC on older browsers or MKV, can’t play here. Download it and open it in your
          video app.
        </span>
      </figcaption>
    </figure>
  );
}

const RATES = [1, 1.25, 1.5, 2, 0.75];

export function AudioPlayer({ d, url, onFail }: { d: Detail; url: string; onFail: () => void }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(d.media?.duration ?? 0);
  const [rate, setRate] = useState(1);

  const seek = (to: number) => {
    const el = audio.current;
    if (!el) return;
    el.currentTime = Math.min(Math.max(0, to), length || el.duration || 0);
    setTime(el.currentTime);
  };
  const toggle = () => {
    const el = audio.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => undefined);
    else el.pause();
  };
  const nextRate = () => {
    const r = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
    setRate(r);
    if (audio.current) audio.current.playbackRate = r;
  };

  const meta = [whereLabel(d), length ? clock(length) : null, d.media?.takenAt ? `recorded ${formatDay(d.media.takenAt)}` : null].filter(Boolean).join(" · ");

  return (
    <div className="mx-auto flex w-full max-w-[960px] items-center gap-8 px-12 py-12 max-lg:px-6 max-md:flex-col max-md:items-stretch max-md:gap-6 max-md:px-4 max-md:py-6">
      <div className="grid size-[220px] shrink-0 place-items-center rounded-[16px] bg-sunken text-muted max-md:size-40 max-md:self-center">
        <Icon name="audio" size={56} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-label tracking-[0.06em] text-muted uppercase">Audio</p>
        <h2 className="mt-1.5 text-h1 break-words text-ink max-md:text-h2">{d.name}</h2>
        <p className="mt-1.5 text-body text-muted">{meta}</p>
        <audio
          ref={audio}
          src={url}
          preload="metadata"
          onError={onFail}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setLength(e.currentTarget.duration)}
        />
        <input
          type="range"
          aria-label="Position"
          aria-valuetext={`${clock(time)} of ${clock(length)}`}
          min={0}
          max={length || 0}
          step={0.1}
          value={Math.min(time, length || 0)}
          onChange={(e) => seek(Number(e.target.value))}
          disabled={!length}
          className="mt-6 h-11 w-full cursor-pointer accent-action"
        />
        <div className="flex justify-between text-small text-muted">
          <span>{clock(time)}</span>
          <span>{length ? clock(length) : "—"}</span>
        </div>
        <div className="mt-3 flex items-center gap-3 max-md:justify-center">
          <IconButton icon="undo" label="Back 15 seconds" variant="outline" onClick={() => seek(time - 15)} />
          <button
            type="button"
            onClick={toggle}
            aria-label={playing ? "Pause" : "Play"}
            className="hit-area inline-flex size-[52px] items-center justify-center rounded-full bg-action text-on-action shadow-md transition-colors duration-(--duration-quick) ease-drey hover:bg-action-hover"
          >
            <Icon name={playing ? "pause" : "play"} size={22} />
          </button>
          <IconButton icon="redo" label="Forward 15 seconds" variant="outline" onClick={() => seek(time + 15)} />
          <Button size="sm" type="button" onClick={nextRate} aria-label={`Playback speed ${rate}×`}>
            {rate}×
          </Button>
        </div>
      </div>
    </div>
  );
}

export function PdfPreview({ d, url }: { d: Detail; url: string }) {
  return (
    <div className="flex h-full min-h-0 w-full bg-sunken p-6 max-md:p-0">
      <iframe src={url} title={d.name} className="h-full min-h-[60dvh] w-full rounded-lg border border-line bg-surface shadow-sm max-md:rounded-none max-md:border-0" />
    </div>
  );
}

const TEXT_LABEL: Record<string, string> = { markdown: "Markdown", code: "Code" };

export function TextPreview({ d, url }: { d: Detail; url: string }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const tooBig = d.size > TEXT_LIMIT;
  useEffect(() => {
    if (tooBig) return;
    setError("");
    fetch(url)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`Your storage answered ${r.status}`))))
      .then(setText, (e) => setError(errorText(e)));
  }, [url, tooBig, attempt]);

  if (tooBig) return <NoPreview d={d} reason={`This file is too big to preview (${formatBytes(d.size)}). Download it instead.`} />;
  const label = TEXT_LABEL[fileKind(d.name, d.contentType)] ?? "Text";
  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-[1040px] flex-col p-6 max-md:p-0">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-line bg-surface max-md:rounded-none max-md:border-x-0">
        <p className="border-b border-line px-7 py-3 text-label tracking-[0.06em] text-muted uppercase max-md:px-4">{label}</p>
        {error ? (
          <div className="p-5">
            <Banner
              tone="bad"
              title="Couldn’t load the preview"
              action={
                <Button size="sm" type="button" icon="refresh" onClick={() => setAttempt((n) => n + 1)}>
                  Try again
                </Button>
              }
            >
              {error}. Your storage may not let this site read files directly. You can still download it.
            </Banner>
          </div>
        ) : text === null ? (
          <div className="flex flex-1 items-center justify-center gap-2 p-10 text-body text-muted" role="status">
            <Spinner size={16} />
            Loading the text
          </div>
        ) : (
          <pre className="m-0 min-h-0 flex-1 overflow-auto px-7 py-6 font-mono text-[14px]/[1.8] font-medium break-words whitespace-pre-wrap text-ink max-md:px-4 max-md:text-[13px]/[1.7]">
            {text}
          </pre>
        )}
      </div>
    </div>
  );
}

export function NoPreview({ d, reason, primary = true }: { d: Detail; reason?: string; primary?: boolean }) {
  const ext = extensionOf(d.name);
  return (
    <div className="mx-auto flex min-h-full w-full max-w-[520px] flex-col items-center justify-center px-4 py-10 text-center">
      <div className="flex h-[150px] w-[120px] items-center justify-center rounded-[10px_26px_10px_10px] border-[2.4px] border-ink bg-surface px-2 font-hand text-[22px] font-bold break-all text-ink">
        {ext || <Icon name="unknown" size={40} />}
      </div>
      <h2 className="mt-5 text-h2 break-words text-ink">Here’s {d.name}</h2>
      <p className="mt-2 max-w-[440px] text-body-lg text-muted">
        {reason ?? "There’s no preview for this kind of file, but it’s stored safely at full size. Download it to open it in the app you use for it."}
      </p>
      {d.downloadUrl && (
        <Button href={d.downloadUrl} external variant={primary ? "primary" : "default"} size="lg" icon="download" className="mt-5">
          Download · {formatBytes(d.size)}
        </Button>
      )}
      <Card padding="none" className="mt-7 grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-1.5 px-[18px] py-3.5 text-left text-body">
        <span className="text-muted">Kind</span>
        <span className="break-words">{kindLabel(d.name, d.contentType)}</span>
        <span className="text-muted">Modified</span>
        <span>
          {formatShortDate(d.lastModified)}
          {d.uploadedBy ? ` by ${d.uploadedBy}` : ""}
        </span>
        <span className="text-muted">Where</span>
        <span className="break-words">{whereLabel(d)}</span>
      </Card>
    </div>
  );
}

export function ArchivedState({ d, busy, onRestore }: { d: Detail; busy: boolean; onRestore: (tier: "Standard" | "Bulk") => void }) {
  const mark = storageState(d.storageClass) ?? "archive";
  const restoring = d.restore === "restoring";
  const place = mark === "freeze" ? "Deep freeze" : "Archive";
  return (
    <div className="mx-auto flex min-h-full w-full max-w-[520px] flex-col items-center justify-center px-4 py-10 text-center">
      <Mascot pose={restoring ? "thinking" : "frozen"} size={96} />
      <StatusMark state={mark} className="mt-4" />
      <h2 className="mt-3 text-h2 text-ink">{restoring ? `Bringing it back from ${place}` : `This file is resting in ${place}`}</h2>
      <p className="mt-2 text-body-lg text-muted">
        {restoring
          ? "Your storage is making a temporary copy. A standard restore takes 3 to 5 hours (up to 12 from Deep freeze). Check back later."
          : `Files in ${place} need a restore before they can be opened or downloaded. It costs a little extra with Amazon, and the copy lasts 7 days.`}
      </p>
      {d.restore === "archived" && d.can.share && (
        <div className="mt-5 flex flex-wrap justify-center gap-3 max-md:w-full max-md:flex-col">
          <Button type="button" disabled={busy} onClick={() => onRestore("Bulk")}>
            Restore slowly, for less
          </Button>
          <Button type="button" variant="primary" icon="restore" loading={busy} onClick={() => onRestore("Standard")}>
            Restore (standard)
          </Button>
        </div>
      )}
      {d.restore === "archived" && !d.can.share && <p className="mt-4 text-body text-ink">Ask the owner to restore it.</p>}
    </div>
  );
}
