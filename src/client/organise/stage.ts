"use client";

import { PALETTES, paintScene, rr } from "@/client/welcome/art";
import type { StageModel } from "@/lib/organise/summary";
import { createAtlas, createSortScene, layoutStage, phoneStageHeight, printPen, type Atlas, type ScenePalette, type SortScene } from "./scene";

type G = CanvasRenderingContext2D;
export type Theme = "light" | "dark";
export type View = "start" | "reading" | "plan" | "play" | "applying" | "undoing" | "done" | "undone" | "error";
export type Look = "photo" | "video" | "doc" | "other";
export type Tile = { look: Look; seed: number };

// snap: no travel. sorted: prints already in their cards. pile: prints back in the pile. progress: share of the cards marked done.
export type GoOptions = { snap?: boolean; sorted?: boolean; pile?: boolean; empty?: boolean; progress?: number };

export const TINT: Record<Theme, string> = { light: "#EAF0FA", dark: "#16294A" };
export const paletteFor = (theme: Theme): ScenePalette => ({ ...PALETTES[theme], tint: TINT[theme] });

// Stand-ins for a picture that has not been read yet or can't be shown. They never borrow someone else's scenery.
function placeholder(g: G, tile: Tile, S: number) {
  if (tile.look === "doc" || tile.look === "other") return paintScene(g, tile.look, S, tile.seed);
  const video = tile.look === "video";
  g.fillStyle = video ? "#262C38" : "#D9D4C9";
  g.fillRect(0, 0, S, S);
  g.fillStyle = video ? "rgba(255,255,255,0.9)" : "rgba(255,254,251,0.75)";
  g.beginPath();
  if (video) {
    g.moveTo(S * 0.41, S * 0.34);
    g.lineTo(S * 0.41, S * 0.66);
    g.lineTo(S * 0.68, S * 0.5);
  } else {
    g.arc(S * 0.68, S * 0.33, S * 0.09, 0, Math.PI * 2);
    g.moveTo(S * 0.12, S * 0.8);
    g.lineTo(S * 0.4, S * 0.44);
    g.lineTo(S * 0.58, S * 0.66);
    g.lineTo(S * 0.7, S * 0.54);
    g.lineTo(S * 0.9, S * 0.8);
  }
  g.closePath();
  g.fill();
  if (video) {
    g.fillStyle = "rgba(255,255,255,0.28)";
    rr(g, S * 0.6, S * 0.81, S * 0.3, S * 0.07, S * 0.035);
    g.fill();
  }
}

export type Stage = {
  load: (tiles: Tile[]) => void;
  thumb: (i: number, source: CanvasImageSource | null) => void;
  setModel: (model: StageModel) => void;
  setLabels: (caption: string, doneTag: string) => void;
  go: (view: View, o?: GoOptions) => void;
  reveal: (frac: number) => void;
  progress: (frac: number) => void;
  replay: () => void;
  skip: () => void;
  setPaused: (paused: boolean) => void;
  sorted: () => boolean;
  settled: () => boolean;
  setTheme: (theme: Theme) => void;
  resize: () => void;
  atlas: () => HTMLCanvasElement;
  font: string;
  destroy: () => void;
};

export type StageOptions = {
  theme: Theme;
  phone: () => boolean;
  reduced: () => boolean;
  onPlayed: () => void;
  onTap: () => void;
};

export function createStage(box: HTMLElement, canvas: HTMLCanvasElement, opts: StageOptions): Stage {
  const doc = box.ownerDocument;
  const win = doc.defaultView ?? window;
  let theme = opts.theme;
  let pal = paletteFor(theme);
  let atlas: Atlas = createAtlas(doc, 0);
  let model: StageModel | null = null;
  let view: View = "start";
  let empty = false;
  let paused = false;
  let dead = false;
  let dpr = 1;
  let sw = 0;
  let sh = 0;
  const font = win.getComputedStyle(box).fontFamily || "system-ui, sans-serif";
  const pen = printPen(doc, () => atlas.canvas, () => pal);
  const scene: SortScene = createSortScene(canvas, {
    layout: (n, shift) => layoutStage(opts.phone(), sw, sh, dpr, n, shift),
    palette: () => pal,
    pen: pen.draw,
    reduced: opts.reduced,
    font,
  });

  const loop = { id: 0, running: false, last: 0, visible: true, hidden: doc.hidden };

  function measure() {
    const cards = model && view !== "reading" && view !== "start" && !empty ? model.cards.length : 0;
    box.style.height = opts.phone() ? `${phoneStageHeight(cards)}px` : "";
    const w = box.clientWidth;
    const h = box.clientHeight;
    if (!w || !h) return;
    dpr = Math.min(2, win.devicePixelRatio || 1);
    sw = w;
    sh = h;
    const cw = Math.round(w * dpr);
    const ch = Math.round(h * dpr);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
  }

  const motionPaused = () => paused && (view === "play" || view === "reading" || view === "applying" || view === "undoing");

  function frame(now: number) {
    loop.id = 0;
    if (dead || !loop.visible || loop.hidden) return void (loop.running = false);
    const dt = loop.last ? Math.min(0.05, (now - loop.last) / 1000) : 1 / 60;
    loop.last = now;
    const busy = !motionPaused() && scene.step(dt);
    scene.render();
    if (busy) loop.id = win.requestAnimationFrame(frame);
    else loop.running = false;
  }

  function wake() {
    if (loop.running || dead || !loop.visible || loop.hidden) return;
    loop.running = true;
    loop.last = 0;
    loop.id = win.requestAnimationFrame(frame);
  }

  const resized = () => {
    if (dead) return;
    measure();
    scene.render();
    wake();
  };
  const ro = new ResizeObserver(resized);
  ro.observe(box);
  const io = new IntersectionObserver((es) => {
    loop.visible = es[0].isIntersecting;
    if (loop.visible) wake();
  }, { threshold: 0.01 });
  io.observe(box);
  const onVisibility = () => {
    loop.hidden = doc.hidden;
    if (!loop.hidden) wake();
  };
  doc.addEventListener("visibilitychange", onVisibility);

  const pointerAt = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    const k = r.width ? canvas.clientWidth / r.width : 1;
    return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k };
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
    const p = pointerAt(e);
    scene.pointer(p.x, p.y, true);
    wake();
  };
  const onLeave = () => {
    scene.pointer(0, 0, false);
    wake();
  };
  const onClick = () => {
    if (opts.phone() && view === "plan" && scene.phase() === "pile") opts.onTap();
  };
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("click", onClick);
  void doc.fonts?.ready.then(() => !dead && scene.render());

  const isSorted = () => scene.phase() === "sorted" || scene.phase() === "sorting";

  return {
    load(tiles) {
      atlas = createAtlas(doc, tiles.length);
      tiles.forEach((t, i) => atlas.paint(i, (g, S) => placeholder(g, t, S)));
      scene.load(tiles.length);
      tiles.forEach((t, i) => (t.look === "doc" || t.look === "other") && scene.ready(i));
      model = null;
      wake();
    },
    thumb(i, source) {
      if (source) atlas.paint(i, (g, S) => g.drawImage(source, 0, 0, S, S));
      scene.ready(i);
      scene.render();
      wake();
    },
    setModel(next) {
      model = next;
      if (view === "start" || view === "reading" || empty) return;
      scene.setPlan(next);
      measure();
      wake();
    },
    setLabels(caption, doneTag) {
      scene.setLabels({ caption, doneTag });
      wake();
    },
    go(next, o = {}) {
      const prev = view;
      view = next;
      empty = !!o.empty;
      paused = false;
      const plan = () => model && scene.setPlan(model);
      if (next === "start" || next === "reading" || o.empty) scene.reset();
      else if (next === "plan") {
        scene.showAll();
        scene.done(false);
        scene.setProgress(0);
        scene.cards(true);
        scene.shift(true, o.snap || prev === "start");
        if (prev !== "play" || o.snap) {
          plan();
          if (o.sorted) scene.place();
        }
      } else if (next === "play") {
        scene.showAll();
        scene.cards(true);
        scene.shift(true, prev === "start");
        scene.play(opts.onPlayed);
      } else if (next === "applying" || next === "undoing") {
        scene.showAll();
        scene.cards(true);
        scene.shift(true, o.snap);
        scene.done(false);
        if (prev === "reading" || prev === "start") plan();
        if (next === "undoing" || o.sorted) {
          if (!isSorted()) scene.place();
        } else if (!isSorted()) scene.play(opts.onPlayed);
        scene.setProgress(o.progress ?? 0);
      } else if (next === "done") {
        scene.showAll();
        scene.cards(true);
        scene.shift(true, o.snap);
        if (scene.phase() !== "sorted") scene.place();
        scene.setProgress(1);
        scene.done(true);
      } else if (next === "undone") {
        scene.showAll();
        scene.done(false);
        scene.setProgress(0);
        if (o.snap || prev === "reading") {
          plan();
          scene.cards(false);
          scene.shift(false, true);
        } else {
          scene.gather(() => {
            scene.cards(false);
            scene.shift(false);
          });
        }
      } else {
        scene.showAll();
        scene.cards(true);
        scene.shift(true, true);
        scene.done(false);
        plan();
        if (!o.pile) scene.place();
        scene.setProgress(o.progress ?? 0);
      }
      measure();
      scene.render();
      wake();
    },
    reveal(frac) {
      scene.reveal(frac);
      wake();
    },
    progress(frac) {
      scene.setProgress(frac);
      wake();
    },
    replay() {
      scene.done(false);
      scene.play(() => scene.done(true));
      wake();
    },
    skip() {
      scene.skip();
      wake();
    },
    setPaused(p) {
      paused = p;
      wake();
    },
    sorted: isSorted,
    settled: () => scene.phase() === "sorted",
    setTheme(t) {
      theme = t;
      pal = paletteFor(t);
      pen.retheme();
      scene.render();
    },
    resize: resized,
    atlas: () => atlas.canvas,
    font,
    destroy() {
      dead = true;
      if (loop.id) win.cancelAnimationFrame(loop.id);
      ro.disconnect();
      io.disconnect();
      doc.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("click", onClick);
    },
  };
}
