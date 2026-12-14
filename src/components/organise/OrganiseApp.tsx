"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Logo, ThemeControl } from "@/components/ui";
import { flag } from "@/lib/flags";
import { DUPLICATE_SPACE, WORDS, count, formatSpace, goLabel, planSentence, plural, staySentence } from "@/lib/organise/summary";
import { createStage, paletteFor, type GoOptions, type Stage, type View } from "@/client/organise/stage";
import { useMedia, useTheme } from "./Art";
import { Panel, panelCopy } from "./Panel";
import { PlanSide } from "./PlanSide";
import { StartView } from "./StartView";
import { useOrganiser } from "./useOrganiser";

type Cloud = { bucket: number; prefix: string; name: string } | null;

const PLAY = "M5.5 3.3v9.4l7.3-4.7z";
const FOCUS: Partial<Record<View, string>> = { plan: "play", play: "skip", reading: "p-a2", applying: "pause", undoing: "pause" };

export function OrganiseApp({ signedIn, cloud }: { signedIn: boolean; cloud: Cloud }) {
  const o = useOrganiser();
  const theme = useTheme();
  const reduced = useMedia("(prefers-reduced-motion: reduce)");
  const phone = useMedia("(max-width: 759px)");
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [landed, setLanded] = useState(true);
  const [sorted, setSorted] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [reel, setReel] = useState(false);
  const [status, setStatus] = useState("");

  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<Stage | null>(null);
  const started = useRef(false);
  const mounted = useRef(false);
  const lead = useRef("");

  const view: View = o.phase === "plan" && playing ? "play" : o.phase === "done" && !landed && !paused ? "applying" : o.phase;
  const working = view === "applying" || view === "undoing";
  const reading = view === "reading" || (view === "plan" && o.busy);
  const sum = reading ? "Reading the folder" : planSentence(o.counts, o.mode);
  const reelOn = flag("organise.reel");

  const live = useRef({ phone, reduced, view, readFrac: 0, play: () => {} });
  live.current.phone = phone;
  live.current.reduced = reduced;
  live.current.view = view;
  live.current.readFrac = o.reading.making ? 0 : o.reading.frac;

  const play = useCallback(() => {
    const v = live.current.view;
    if (v === "plan") setPlaying(true);
    else if (v === "done") stage.current?.replay();
  }, []);
  live.current.play = play;

  const copy = panelCopy(o, view, { reelOn, openReel: () => setReel(true), openConfirm: () => setConfirm(true) });

  useEffect(() => {
    if (!box.current || !canvas.current) return;
    const s = createStage(box.current, canvas.current, {
      theme: "light",
      phone: () => live.current.phone,
      reduced: () => live.current.reduced,
      onPlayed: () => {
        setPlaying(false);
        setLanded(true);
        setSorted(true);
      },
      onTap: () => live.current.play(),
    });
    stage.current = s;
    return () => {
      s.destroy();
      stage.current = null;
    };
  }, []);

  const { recover, openCloud, sample } = o;
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void recover().then((took) => {
      if (took) return;
      if (cloud) void openCloud(cloud.bucket, cloud.prefix, cloud.name);
      else if (new URLSearchParams(location.search).get("demo") === "1") void sample();
    });
  }, [cloud, recover, openCloud, sample]);

  useEffect(() => stage.current?.setTheme(theme), [theme]);
  useEffect(() => stage.current?.resize(), [phone, reduced]);

  const { tiles, watchThumbs } = o;
  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    s.load(tiles);
    return watchThumbs((i, thumb) => {
      s.thumb(i, thumb);
      if (live.current.view === "reading") s.reveal(live.current.readFrac);
    });
  }, [tiles, watchThumbs]);

  useEffect(() => stage.current?.setModel(o.model), [o.model]);
  useEffect(() => stage.current?.setLabels(o.counts.stay && o.counts.moved ? `${count(o.counts.stay)} stay here` : "", WORDS[o.mode].tag), [o.counts, o.mode]);

  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    const part = o.work.total ? o.work.done / o.work.total : 0;
    const t = o.trouble;
    const opts: GoOptions =
      view === "applying"
        ? { sorted: o.work.done > 0, progress: part }
        : view === "error"
          ? { empty: t === "empty" || t === "locked", pile: t === "resume", progress: t === "failed" ? 1 : t === "access" && o.work.kind === "apply" ? part : 0 }
          : {};
    s.go(view, opts);
    if (view === "applying") setLanded(s.settled());
    setSorted(s.sorted());
    setPaused(false);
    setConfirm(false);
    setReel(false);
    if (!mounted.current) return void (mounted.current = true);
    const active = document.activeElement;
    if (active && active !== document.body && !root.current?.contains(active)) return;
    const key = view === "start" ? (o.canPick ? "choose" : "sample") : (FOCUS[view] ?? "p-a1");
    const target = root.current?.querySelector<HTMLElement>(`[data-so="${key}"]`) ?? root.current?.querySelector<HTMLElement>('[data-so="p-a2"]');
    target?.focus({ preventScroll: true });
    // Runs when the screen changes; the numbers it reads are the ones from that same moment.
  }, [view, o.trouble]);

  useEffect(() => {
    if (view === "applying") stage.current?.progress(o.work.total ? o.work.done / o.work.total : 0);
  }, [view, o.work]);

  useEffect(() => {
    if (view === "reading") stage.current?.reveal(o.reading.making ? 0 : o.reading.frac);
  }, [view, o.reading]);

  useEffect(() => stage.current?.setPaused(paused), [paused]);

  useEffect(() => {
    const said = lead.current;
    lead.current = "";
    setStatus(view === "start" ? "Start" : view === "reading" ? "Reading the folder" : view === "plan" ? `${said || (sorted ? "Sorted. " : "")}${sum}` : view === "play" ? "Playing the sort" : view === "applying" ? `${WORDS[o.mode].doing} files` : view === "undoing" ? "Putting files back" : copy.title);
    // The title of a finished or failed run is announced once, when that screen opens.
  }, [view, sum, sorted, o.trouble]);

  const closeConfirm = useCallback(() => {
    setConfirm(false);
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('[data-so="p-a2"]')?.focus({ preventScroll: true }));
  }, []);
  const closeReel = useCallback(() => {
    setReel(false);
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('[data-so="p-a1"]')?.focus({ preventScroll: true }));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest('input,select,textarea,[contenteditable="true"]')) return;
      const k = e.key.toLowerCase();
      const v = live.current.view;
      if (k === " " || e.code === "Space") {
        if (t?.closest("button,a")) return;
        if (v === "plan" || v === "done") {
          e.preventDefault();
          play();
        } else if (v === "play") {
          e.preventDefault();
          setPaused((p) => !p);
        }
      } else if (k === "r") {
        if (v !== "plan" && v !== "done") return;
        e.preventDefault();
        play();
      } else if (k === "z") {
        if (v !== "done" || confirm || !o.run) return;
        e.preventDefault();
        setReel(false);
        setConfirm(true);
      } else if (k === "escape") {
        if (confirm) closeConfirm();
        else if (reel) closeReel();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [play, confirm, reel, o.run, closeConfirm, closeReel]);

  const reelInput = useCallback(() => {
    const s = stage.current;
    return s ? { atlas: s.atlas(), prints: o.tiles.length, model: o.model, palette: paletteFor(theme), reduced: () => live.current.reduced, font: s.font } : null;
  }, [o.tiles, o.model, theme]);

  const showFolders = view !== "start" && view !== "reading" && o.trouble !== "empty" && o.trouble !== "locked";
  const fresh = view === "plan" && !sorted;

  return (
    <div ref={root} className="so" data-so="root" data-state={view} data-view={view === "start" ? "start" : view === "plan" || view === "play" ? "plan" : "panel"} data-rm={reduced}>
      <a href="#so-main" className="so-skip">
        Skip to content
      </a>
      <header className="so-top">
        <button type="button" className="so-home" data-so="top-start" aria-label="Smart Organise, back to the start" aria-disabled={working} onClick={() => !working && o.home()}>
          <Logo size={38} decorative className="so-logo" />
          <span className="so-app">Smart Organise</span>
        </button>
        {view !== "start" && o.folderName && (
          <span className="so-folder">
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path d="M1.5 4.2c0-.8.6-1.4 1.4-1.4h3l1.4 1.6h5.8c.8 0 1.4.6 1.4 1.4v5.6c0 .8-.6 1.4-1.4 1.4H2.9c-.8 0-1.4-.6-1.4-1.4z" fill="currentColor" />
            </svg>
            <span data-so="folder-name">{o.folderName}</span>
          </span>
        )}
        {view !== "start" && (o.origin?.kind === "sample" || o.reading.making) && <span className="so-proto">Sample files, nothing on disk changes</span>}
        <nav className="so-nav" aria-label="Smart Organise">
          {signedIn && (
            <a href="/home" className="so-navlink">
              Open Drey
            </a>
          )}
          <a href="/organise/privacy" className="so-navlink">
            Privacy
          </a>
          <ThemeControl variant="segmented" className="so-theme" />
        </nav>
      </header>
      <main id="so-main" tabIndex={-1} className="so-main">
        <StartView o={o} theme={theme} />
        <section className="so-work" aria-label="Sort plan">
          <div className="so-stagecol">
            <div className="so-stats">
              <div className="so-stat">
                <b data-so="s-files">{count(o.stats.files)}</b>
                <span>Files</span>
              </div>
              <div className="so-stat">
                <b data-so="s-photos">{count(o.stats.photos)}</b>
                <span>Photos</span>
              </div>
              <div className="so-stat">
                <b data-so="s-videos">{count(o.stats.videos)}</b>
                <span>Videos</span>
              </div>
              <div className="so-stat">
                <b data-so="s-dups">{count(o.stats.duplicates)}</b>
                <span>Duplicates</span>
              </div>
              <div className="so-stat" title={DUPLICATE_SPACE.note}>
                <b data-so="s-space">{formatSpace(o.stats.inDuplicates)}</b>
                <span>{DUPLICATE_SPACE.label}</span>
                <span className="so-sr">{DUPLICATE_SPACE.note}</span>
              </div>
            </div>
            <div ref={box} className="so-stage" data-so="stagebox">
              <canvas ref={canvas} data-so="stage" aria-hidden="true" />
              {showFolders && (
                <ul className="so-sr" data-so="folders" aria-label="Folders in this plan">
                  {o.model.cards.map((c) => (
                    <li key={c.name}>
                      {c.name}: {plural(c.total, "file")}
                      {c.isNew ? ", new folder" : ""}
                    </li>
                  ))}
                </ul>
              )}
              <div className="so-stagectl">
                {(view === "plan" || view === "done") && (
                  <button type="button" className="so-chip" data-so="play" onClick={play}>
                    <svg viewBox="0 0 16 16" aria-hidden="true">
                      <path d={PLAY} fill="currentColor" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
                    </svg>
                    <span data-so="play-label">{fresh ? "Play the sort" : "Replay"}</span>
                    <span className="so-kbd" aria-hidden="true">
                      {fresh ? "Space" : "R"}
                    </span>
                  </button>
                )}
                {view === "play" && (
                  <button type="button" className="so-chip" data-so="skip" onClick={() => stage.current?.skip()}>
                    Skip
                  </button>
                )}
                {(view === "play" || view === "reading" || working) && (
                  <button type="button" className="so-chip so-chip-ic" data-so="pause" data-paused={paused} aria-label={paused ? "Play animation" : "Pause animation"} onClick={() => setPaused((p) => !p)}>
                    <svg viewBox="0 0 16 16" aria-hidden="true">
                      {paused ? <path d={PLAY} fill="currentColor" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" /> : <path d="M5.2 3.5v9M10.8 3.5v9" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}
                    </svg>
                  </button>
                )}
              </div>
            </div>
          </div>
          <aside className="so-side">
            {view === "plan" || view === "play" ? (
              <PlanSide o={o} theme={theme} onSay={(said) => (lead.current = said)} />
            ) : (
              view !== "start" && (
                <Panel o={o} view={view} copy={copy} confirm={confirm} reel={reel} signedIn={signedIn} palette={paletteFor(theme)} reelInput={reelInput} onCloseConfirm={closeConfirm} onCloseReel={closeReel} />
              )
            )}
          </aside>
        </section>
      </main>
      {(view === "reading" || view === "plan" || view === "play") && (
        <footer className="so-apply" data-so="apply">
          <div className="so-sumwrap">
            <p className="so-sum" data-so="sum">
              {sum}
            </p>
            <p className="so-sub" data-so="sub">
              {reading ? "The plan appears when every file is counted" : staySentence(o.counts)}
            </p>
          </div>
          <div className="so-seg" role="group" aria-label="Move or copy">
            <button type="button" data-so="mode-move" aria-pressed={o.mode === "move"} onClick={() => o.setMode("move")}>
              Move
            </button>
            <button type="button" data-so="mode-copy" aria-pressed={o.mode === "copy"} onClick={() => o.setMode("copy")}>
              Copy
            </button>
          </div>
          <button type="button" className="so-btn so-go" data-so="go" data-primary="true" disabled={reading || !o.counts.moved} onClick={() => void o.apply()}>
            {reading ? "Reading the folder first" : goLabel(o.counts, o.mode)}
          </button>
        </footer>
      )}
      <p className="so-sr" data-so="status" role="status">
        {status}
      </p>
    </div>
  );
}
