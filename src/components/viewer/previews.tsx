"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { apiUrl, errorText } from "@/client/api";
import { formatBytes, formatDay, formatShortDate, WALL_CLOCK } from "@/client/format";
import { noteImage, shapeOf, type Shape } from "@/client/media-shape";
import { Banner, Button, Card, Icon, IconButton, LoadingRegion, Mascot, SkeletonLines, Spinner, StatusMark, cn, fileKind } from "@/components/ui";
import { storageState } from "@/components/library/util";
import { type Detail, clock, extensionOf, kindLabel, previewUrl, smallerCopy, whereLabel } from "./detail";
import { VideoBox } from "./VideoBox";
import { PictureNote, VideoNote } from "./MediaNote";
import { REST, TAP_ZOOM, between, middle, settle, zoomAround, zoomLevel, type Point, type View } from "./zoom";

export const TEXT_LIMIT = 2 * 1024 ** 2;

const PREVIEW_EDGE = 2048;

export function preloadNear(d: Detail) {
  const saving = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
  for (const n of d.near ?? []) {
    if (n.thumb) new Image().src = apiUrl("/thumb", { bucket: d.bucket.id, key: n.key });
    if (n.preview && !saving) new Image().src = apiUrl("/preview", { bucket: d.bucket.id, key: n.key, v: n.v });
  }
}

// Pinch, double-tap and drag for the picture. A single tap is reported after a short wait, once it can't be the first half of a double-tap.
function useZoom(onTap?: () => void, onZoom?: (zoomed: boolean) => void) {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>(REST);
  const [gliding, setGliding] = useState(false);
  const live = useRef<View>(REST);
  const fingers = useRef(new Map<number, Point>());
  const gesture = useRef<{ from: View; span: number; at: Point; moved: boolean; began: number } | null>(null);
  const lastTap = useRef<(Point & { time: number }) | null>(null);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const told = useRef({ onTap, onZoom });
  told.current = { onTap, onZoom };

  useEffect(
    () => () => {
      clearTimeout(tapTimer.current);
      told.current.onZoom?.(false);
    },
    [],
  );

  const centre = (): Point => {
    const r = box.current!.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  const show = (next: View, glide: boolean) => {
    const v = settle(next, box.current?.clientWidth ?? 0, box.current?.clientHeight ?? 0);
    if (v.s > 1 !== live.current.s > 1) told.current.onZoom?.(v.s > 1);
    live.current = v;
    setGliding(glide);
    setView(v);
  };
  const around = (from: View, was: Point, now: Point, s: number) => zoomAround(from, was, now, s, centre());
  const rebase = () => {
    const pts = [...fingers.current.values()];
    if (!pts.length) return (gesture.current = null);
    const two = pts.length > 1;
    gesture.current = { from: live.current, span: two ? between(pts[0], pts[1]) : 0, at: two ? middle(pts[0], pts[1]) : pts[0], moved: two || !!gesture.current?.moved, began: gesture.current?.began ?? Date.now() };
  };

  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      box.current?.setPointerCapture(e.pointerId);
      fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.current.size === 1) gesture.current = null;
      rebase();
    },
    onPointerMove: (e: React.PointerEvent) => {
      const g = gesture.current;
      if (!g || !fingers.current.has(e.pointerId)) return;
      fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const pts = [...fingers.current.values()];
      if (pts.length > 1) return show(around(g.from, g.at, middle(pts[0], pts[1]), zoomLevel((g.from.s * between(pts[0], pts[1])) / (g.span || 1))), false);
      if (between(pts[0], g.at) > 8) g.moved = true;
      if (g.from.s > 1 && g.moved) show({ s: g.from.s, x: g.from.x + pts[0].x - g.at.x, y: g.from.y + pts[0].y - g.at.y }, false);
    },
    onPointerUp: (e: React.PointerEvent) => {
      const g = gesture.current;
      if (!fingers.current.delete(e.pointerId)) return;
      if (fingers.current.size) return void rebase();
      gesture.current = null;
      if (!g || g.moved || Date.now() - g.began > 350) return;
      const here = { x: e.clientX, y: e.clientY };
      const last = lastTap.current;
      clearTimeout(tapTimer.current);
      if (last && Date.now() - last.time < 320 && between(last, here) < 40) {
        lastTap.current = null;
        return show(live.current.s > 1 ? REST : around(REST, here, here, TAP_ZOOM), true);
      }
      lastTap.current = { ...here, time: Date.now() };
      if (e.pointerType !== "mouse") tapTimer.current = setTimeout(() => told.current.onTap?.(), 300);
    },
    onPointerCancel: (e: React.PointerEvent) => {
      fingers.current.delete(e.pointerId);
      rebase();
    },
  };
  return { box, view, gliding, handlers };
}

export function ImagePreview({ d, onFail, onTap, onZoom }: { d: Detail; onFail: () => void; onTap?: () => void; onZoom?: (zoomed: boolean) => void }) {
  const preview = d.previewable ? previewUrl(d) : null;
  const small = d.thumb ? apiUrl("/thumb", { bucket: d.bucket.id, key: d.key }) : null;
  // The small picture has the right shape; the longest side comes from the file, capped at the resized copy's.
  const sized = (shape: Shape) => {
    const longest = Math.max(d.media?.width ?? 0, d.media?.height ?? 0) || PREVIEW_EDGE;
    const scale = (d.previewable ? Math.min(longest, PREVIEW_EDGE) : longest) / Math.max(shape.w, shape.h);
    return { w: Math.round(shape.w * scale), h: Math.round(shape.h * scale) };
  };
  const [src, setSrc] = useState(preview ?? d.viewUrl!);
  const [ready, setReady] = useState(false);
  const [sharp, setSharp] = useState(false);
  // A small picture seen earlier in this visit gives the box its shape on the very first frame.
  const [size, setSize] = useState<{ w: number; h: number } | null>(() => {
    const known = shapeOf(small);
    return known ? sized(known) : null;
  });
  const [slow, setSlow] = useState(false);
  const smallRef = useRef<HTMLImageElement>(null);
  const { box, view, gliding, handlers } = useZoom(onTap, onZoom);
  // With the small picture already showing there is no hurry to say the sharper one is still coming.
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), small ? 1500 : 400);
    return () => clearTimeout(t);
  }, [small]);
  // The small picture stays under the sharper one until that has fully arrived, so the two never dim each other.
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => setSharp(true), 320);
    return () => clearTimeout(t);
  }, [ready]);
  const usingPreview = src === preview;
  const still = "absolute inset-0 size-full rounded-sm object-contain max-md:rounded-none";
  const layer = cn(still, "transition-opacity duration-(--duration-sheet) ease-drey motion-reduce:transition-none");

  const fromThumb = (img: HTMLImageElement) => {
    noteImage(img);
    if (size || !img.naturalWidth) return;
    setSize(sized({ w: img.naturalWidth, h: img.naturalHeight }));
  };
  // A small picture the browser already holds can be complete before its load handler is attached.
  useLayoutEffect(() => {
    if (smallRef.current?.complete) fromThumb(smallRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <figure className="m-0 flex h-full min-h-0 w-full flex-col items-center justify-center gap-3">
      <div
        ref={box}
        data-flight=""
        className={cn("relative min-h-0 max-w-full flex-initial touch-none select-none", view.s > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in")}
        style={size ? { width: size.w, aspectRatio: `${size.w} / ${size.h}` } : { width: "100%", flex: "1 1 0%" }}
        aria-busy={!ready}
        {...handlers}
      >
        <div
          className={cn("absolute inset-0", gliding && "transition-transform duration-(--duration-base) ease-drey motion-reduce:transition-none")}
          style={{ transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.s})` }}
        >
          {small && !sharp && (
            <img
              ref={smallRef}
              className={still}
              src={small}
              alt=""
              aria-hidden
              draggable={false}
              decoding="sync"
              onLoad={(e) => fromThumb(e.currentTarget)}
            />
          )}
          <img
            className={cn(layer, ready ? "opacity-100" : "opacity-0")}
            src={src}
            alt={d.name}
            draggable={false}
            onLoad={(e) => {
              const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
              setSize(w && h ? { w, h } : null);
              setReady(true);
              preloadNear(d);
            }}
            onError={() => (usingPreview && d.viewUrl ? setSrc(d.viewUrl) : onFail())}
          />
        </div>
        {!ready && slow && (
          <span className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full bg-paper/85 px-3 py-1.5 text-caption text-ink shadow-sm" role="status">
            <Spinner size={14} />
            {d.thumb ? "Loading a sharper copy" : "Opening the picture"}
          </span>
        )}
      </div>
      {usingPreview && <PictureNote quiet={!(ready && view.s === 1 && size && smallerCopy(size, d.media, PREVIEW_EDGE))} />}
    </figure>
  );
}

export function VideoPreview({ d, url, onFail }: { d: Detail; url: string; onFail: () => void }) {
  return (
    <figure className="m-0 flex h-full min-h-0 w-full flex-col items-center justify-center gap-3">
      <VideoBox
        url={url}
        poster={d.thumb ? apiUrl("/thumb", { bucket: d.bucket.id, key: d.key }) : undefined}
        guess={d.media?.width && d.media.height ? { w: d.media.width, h: d.media.height } : null}
        onFail={onFail}
      >
        Your browser can’t play this video. Download it instead.
      </VideoBox>
      <VideoNote />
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

  const meta = [whereLabel(d), length ? clock(length) : null, d.media?.takenAt ? `recorded ${formatDay(d.media.takenAt, WALL_CLOCK)}` : null].filter(Boolean).join(" · ");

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
          className="mt-6 h-11 w-full accent-action"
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
          <LoadingRegion label="Loading the text" className="min-h-0 flex-1 px-7 py-6 max-md:px-4">
            <SkeletonLines lines={9} first="h-3" rest="h-3" />
          </LoadingRegion>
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
