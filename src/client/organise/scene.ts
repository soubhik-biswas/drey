"use client";

import { c01, clamp, eBack, eInOut, eOut, lerp, rng, rr, spring, wrapPi, type Palette, type Spring } from "@/client/welcome/art";
import { count as fmt, type StageModel } from "@/lib/organise/summary";

type G = CanvasRenderingContext2D;

export const PRINT = 96;
const ATLAS_COLS = 12;
const GOLDEN_ANGLE = 2.39996323;

export type ScenePalette = Palette & { tint: string };

export type Atlas = { canvas: HTMLCanvasElement; paint: (i: number, draw: (g: G, size: number) => void) => void };

export function createAtlas(doc: Document, count: number): Atlas {
  const canvas = doc.createElement("canvas");
  canvas.width = ATLAS_COLS * PRINT;
  canvas.height = Math.max(1, Math.ceil(count / ATLAS_COLS)) * PRINT;
  const g = canvas.getContext("2d")!;
  return {
    canvas,
    paint(i, draw) {
      g.save();
      g.translate((i % ATLAS_COLS) * PRINT, Math.floor(i / ATLAS_COLS) * PRINT);
      g.beginPath();
      g.rect(0, 0, PRINT, PRINT);
      g.clip();
      g.clearRect(0, 0, PRINT, PRINT);
      draw(g, PRINT);
      g.restore();
    },
  };
}

function shadowSprite(doc: Document, pal: Palette): HTMLCanvasElement {
  const c = doc.createElement("canvas");
  c.width = c.height = 96;
  const s = c.getContext("2d")!;
  s.shadowColor = `rgb(${pal.shadow})`;
  s.shadowBlur = 13;
  s.shadowOffsetX = 300;
  s.fillStyle = "#000";
  s.fillRect(-300 + 26, 26, 44, 44);
  return c;
}

export type PrintPen = (g: G, id: number, x: number, y: number, size: number, rot: number, lift: number, alpha: number) => void;

// Draws one print: a soft shadow, a paper border, and the picture from the atlas.
export function printPen(doc: Document, atlas: () => HTMLCanvasElement, pal: () => Palette): { draw: PrintPen; retheme: () => void } {
  let shadow = shadowSprite(doc, pal());
  return {
    retheme: () => (shadow = shadowSprite(doc, pal())),
    draw(g, id, x, y, size, rot, lift, alpha) {
      if (alpha <= 0.004 || size <= 0.5) return;
      const P = pal();
      const l = Math.min(lift, 1.5);
      const h = size / 2;
      const d = size * (1.9 + 0.42 * l);
      const oy = size * (0.05 + 0.1 * l);
      g.save();
      g.translate(x, y);
      if (rot) g.rotate(rot);
      g.globalAlpha = Math.min(1, P.shadowA * (1 + 0.55 * l)) * alpha;
      g.drawImage(shadow, -d / 2, -d / 2 + oy, d, d);
      g.globalAlpha = alpha;
      g.fillStyle = P.print;
      rr(g, -h, -h, size, size, Math.max(1, size * 0.045));
      g.fill();
      const b = Math.max(1, size * 0.065);
      g.drawImage(atlas(), (id % ATLAS_COLS) * PRINT, Math.floor(id / ATLAS_COLS) * PRINT, PRINT, PRINT, -h + b, -h + b, size - 2 * b, size - 2 * b);
      g.restore();
    },
  };
}

function drawIcon(g: G, P: Palette, name: "folder" | "tick", cx: number, cy: number, z: number) {
  g.save();
  g.translate(cx, cy);
  g.lineCap = "round";
  g.lineJoin = "round";
  if (name === "folder") {
    g.fillStyle = P.brass;
    rr(g, -z / 2, -z * 0.42, z * 0.5, z * 0.3, z * 0.09);
    g.fill();
    rr(g, -z / 2, -z * 0.26, z, z * 0.68, z * 0.12);
    g.fill();
  } else {
    g.strokeStyle = P.green;
    g.lineWidth = Math.max(1.6, z * 0.15);
    g.beginPath();
    g.moveTo(-z * 0.36, z * 0.02);
    g.lineTo(-z * 0.1, z * 0.28);
    g.lineTo(z * 0.38, -z * 0.26);
    g.stroke();
  }
  g.restore();
}

function fitText(g: G, text: string, x: number, y: number, maxW: number) {
  const w = g.measureText(text).width;
  if (w <= maxW) return void g.fillText(text, x, y);
  if (w * 0.88 <= maxW) {
    g.save();
    g.translate(x, y);
    g.scale(maxW / w, 1);
    g.fillText(text, 0, 0);
    g.restore();
    return;
  }
  let t = text;
  while (t.length > 2 && g.measureText(t + "…").width > maxW) t = t.slice(0, -1);
  g.fillText(t.trimEnd() + "…", x, y);
}

export type Layout = {
  ph: boolean;
  w: number;
  h: number;
  k: number;
  cards: { x: number; y: number }[];
  two: boolean;
  capMaxY: number;
  cw: number;
  ch: number;
  pad: number;
  head: number;
  icon: number;
  rad: number;
  fsName: number;
  fsBadge: number;
  fsPill: number;
  stick: number;
  pile: { x: number; y: number; r: number };
  gcols: number;
  pitch: number;
  mini: number;
  gridTop: number;
  grows: number;
  cap: number;
  psize: number;
  rmax: number;
};

type Draft = Omit<Layout, "gcols" | "pitch" | "mini" | "gridTop" | "grows" | "cap" | "psize" | "rmax">;

function cardMetrics(d: Draft): Layout {
  const gcols = d.two ? clamp(Math.floor((d.cw - 2 * d.pad) / 15), 3, 6) : clamp(Math.floor((d.cw - 2 * d.pad) / 21), 4, 9);
  const pitch = (d.cw - 2 * d.pad) / gcols;
  const gridTop = d.two ? d.pad + 36 : d.pad + d.head + 6;
  const grows = Math.max(1, Math.floor((d.ch - gridTop - d.pad + 1) / pitch));
  const psize = d.pile.r * (d.ph ? 0.3 : 0.26);
  return { ...d, gcols, pitch, mini: pitch - (d.two ? 1.6 : 2.4), gridTop, grows, cap: gcols * grows, psize, rmax: d.pile.r - psize * 0.55 };
}

const columnsFor = (n: number) => (n <= 4 ? 2 : n <= 6 ? 3 : 4);

export const PHONE_PILE = 150;

export function phoneStageHeight(n: number): number {
  if (!n) return 280;
  const cols = columnsFor(n);
  return 16 + PHONE_PILE + 38 + Math.ceil(n / cols) * ((cols > 2 ? 82 : 96) + 12) + 52;
}

// shift runs from 0 (pile alone, centred) to 1 (pile beside the folder cards).
export function layoutStage(phone: boolean, w: number, h: number, dpr: number, n: number, shift: number): Layout {
  const cards: { x: number; y: number }[] = [];
  const cols = columnsFor(n);
  if (phone) {
    const gap = 6;
    const two = cols > 2;
    const cw = (w - 12 - (cols - 1) * gap) / cols;
    const ch = two ? 82 : 96;
    for (let i = 0; i < n; i++) cards.push({ x: 6 + (i % cols) * (cw + gap), y: 16 + PHONE_PILE + 38 + Math.floor(i / cols) * (ch + 12) });
    return cardMetrics({
      ph: true, w, h, k: dpr, cards, two, capMaxY: 16 + PHONE_PILE + 14, cw, ch, pad: 6, head: 22, icon: 12, rad: 10, fsName: 11, fsBadge: 11, fsPill: 11, stick: 3,
      pile: { x: w / 2, y: lerp(Math.min(h / 2, 130), 16 + PHONE_PILE / 2, shift), r: PHONE_PILE / 2 },
    });
  }
  const pad = 16;
  const gap = 14;
  const d = clamp(Math.min(h * 0.6, w * 0.3), 150, 320);
  const rows = Math.max(1, Math.ceil(n / cols));
  const ax = pad + d + 40;
  const aw = w - ax - pad - 6;
  const cw = Math.min(230, (aw - (cols - 1) * gap) / cols);
  const ch = Math.min(200, (h - 2 * pad - 20 - (rows - 1) * gap) / rows);
  const gw = cols * cw + (cols - 1) * gap;
  const gh = rows * ch + (rows - 1) * gap;
  const gx = ax + (aw - gw) / 2;
  const gy = (h - gh) / 2 + 4;
  for (let i = 0; i < n; i++) cards.push({ x: gx + (i % cols) * (cw + gap), y: gy + Math.floor(i / cols) * (ch + gap) });
  return cardMetrics({
    ph: false, w, h, k: dpr, cards, two: false, capMaxY: h - 70, cw, ch, pad: 10, head: 24, icon: 15, rad: 12, fsName: 12.5, fsBadge: 11, fsPill: 12, stick: 6,
    pile: { x: lerp(w / 2, pad + d / 2 + 10, shift), y: h / 2 - 8, r: d / 2 },
  });
}

export const REEL_W = 270;
export const REEL_H = 480;

export function layoutReel(pixelWidth: number, n: number): Layout {
  const cols = n <= 6 ? 3 : 4;
  const gap = 6;
  const cw = (REEL_W - 20 - (cols - 1) * gap) / cols;
  const ch = 62;
  const cards: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) cards.push({ x: 10 + (i % cols) * (cw + gap), y: 252 + Math.floor(i / cols) * (ch + gap + 4) });
  const L = cardMetrics({
    ph: true, w: REEL_W, h: REEL_H, k: pixelWidth / REEL_W, cards, two: true, capMaxY: 300, cw, ch, pad: 5, head: 20, icon: 10, rad: 8, fsName: 9, fsBadge: 9, fsPill: 10, stick: 2,
    pile: { x: 135, y: 128, r: 92 },
  });
  const gridTop = L.pad + 30;
  const grows = Math.max(1, Math.floor((L.ch - gridTop - L.pad + 1) / L.pitch));
  return { ...L, gridTop, grows, cap: L.gcols * grows };
}

type Flight = { t0: number; dur: number; toCard: boolean; sign: number; from: Pose | null };
type Pose = { x: number; y: number; rot: number; size: number; lift?: number };
type Print = {
  id: number;
  w: number;
  pi: number;
  pi2: number;
  tilt: number;
  where: "hidden" | "pile" | "fly" | "card";
  ready: boolean;
  dest: number;
  card: number;
  slot: number;
  f: Flight | null;
  launchAt: number;
  lift: Spring;
  landT: number;
  popT: number;
};
type Folder = { name: string; total: number; isNew: boolean; count: number; next: number; bump: Spring };

export type ScenePhase = "empty" | "pile" | "sorting" | "sorted" | "gather";

export type SortScene = {
  phase: () => ScenePhase;
  load: (prints: number) => void;
  ready: (i: number) => void;
  reset: () => void;
  reveal: (frac: number) => void;
  showAll: () => void;
  setPlan: (model: StageModel) => void;
  place: () => void;
  play: (onDone?: (secs: number) => void) => void;
  skip: () => void;
  gather: (then?: () => void, keepDone?: boolean) => void;
  cards: (on: boolean) => void;
  shift: (on: boolean, snap?: boolean) => void;
  done: (on: boolean) => void;
  pointer: (x: number, y: number, inside: boolean) => void;
  setProgress: (p: number) => void;
  setLabels: (l: { caption?: string; doneTag?: string; showNew?: boolean }) => void;
  shiftNow: () => number;
  step: (dt: number) => boolean;
  render: () => void;
};

export type SceneOptions = {
  layout: (cards: number, shift: number) => Layout;
  palette: () => ScenePalette;
  pen: PrintPen;
  reduced: () => boolean;
  font: string;
  fillBackground?: boolean;
};

// The pile of prints and the folder cards they fly into. The stage and the reel each run one.
export function createSortScene(cv: HTMLCanvasElement, opts: SceneOptions): SortScene {
  const g = cv.getContext("2d")!;
  const rs = rng(4242);
  const rm = opts.reduced;
  const FONT = opts.font;
  let N = 0;
  let prints: Print[] = [];
  let folders: Folder[] = [];
  let phase: ScenePhase = "empty";
  let T = 0;
  let phi = 0;
  let stay = 0;
  let onDone: ((secs: number) => void) | null = null;
  let sortStart = 0;
  let lastLand = 0;
  let applyP = 0;
  let moved = 0;
  let fade = 1;
  let lay: Layout | null = null;
  let gatherEnd = 0;
  let afterGather: (() => void) | null = null;
  let caption = "";
  let doneTag = "Moved";
  let showNew = true;
  const cardsA: Spring = { x: 0, v: 0 };
  const shiftS: Spring = { x: 0, v: 0 };
  const pack: Spring = { x: 0, v: 0 };
  const doneA: Spring = { x: 0, v: 0 };
  const lean = { x: { x: 0, v: 0 }, y: { x: 0, v: 0 } };
  const ptr = { x: 0, y: 0, inside: false };
  let cardsOn = 0;
  let shiftOn = 0;
  let doneOn = 0;

  const L0 = () => (lay = opts.layout(folders.length, shiftS.x));

  function pilePos(pr: Print, L: Layout): Pose {
    const r1 = L.rmax * Math.sqrt((pr.pi + 0.5) / N);
    const t1 = pr.pi * GOLDEN_ANGLE + phi;
    let x = Math.cos(t1) * r1;
    let y = Math.sin(t1) * r1;
    const k = pack.x;
    if (k > 0.001 && pr.dest < 0 && stay > 0) {
      const rm2 = Math.max(L.psize * 0.9, L.rmax * Math.sqrt(stay / N));
      const r2 = rm2 * Math.sqrt((pr.pi2 + 0.5) / stay);
      const t2 = pr.pi2 * GOLDEN_ANGLE + phi;
      x = lerp(x, Math.cos(t2) * r2, k);
      y = lerp(y, Math.sin(t2) * r2, k);
    }
    const lf = 0.35 + (0.65 * Math.sqrt(x * x + y * y)) / L.rmax;
    return { x: L.pile.x + x + lean.x.x * lf, y: L.pile.y + y + lean.y.x * lf, rot: wrapPi(pr.tilt + phi), size: L.psize };
  }

  function slotPos(ci: number, slot: number, L: Layout): Pose {
    const cd = L.cards[ci];
    if (!cd) return { x: L.pile.x, y: L.pile.y, rot: 0, size: 1 };
    if (slot >= L.cap) return { x: cd.x + L.cw - 10, y: cd.y + 4, rot: 0, size: 2 };
    return { x: cd.x + L.pad + ((slot % L.gcols) + 0.5) * L.pitch, y: cd.y + L.gridTop + (Math.floor(slot / L.gcols) + 0.5) * L.pitch, rot: 0, size: L.mini };
  }

  function flyPose(pr: Print, L: Layout): Pose {
    const f = pr.f!;
    const p = c01((T - f.t0) / f.dur);
    const A = f.toCard ? pilePos(pr, L) : (f.from ?? slotPos(pr.card, pr.slot, L));
    const B = f.toCard ? slotPos(pr.card, pr.slot, L) : pilePos(pr, L);
    const e = eInOut(p);
    const dx = B.x - A.x;
    const dy = B.y - A.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    const bow = d * 0.3 * f.sign;
    const cx = (A.x + B.x) / 2 - (dy / d) * bow;
    const cy = (A.y + B.y) / 2 + (dx / d) * bow - d * 0.1;
    const u = 1 - e;
    const sw = Math.sin(Math.PI * p);
    return {
      x: u * u * A.x + 2 * u * e * cx + e * e * B.x,
      y: u * u * A.y + 2 * u * e * cy + e * e * B.y,
      rot: f.toCard ? lerp(A.rot, 0, eOut(c01(p / 0.6))) : lerp(A.rot, B.rot, e),
      size: lerp(A.size, B.size, e) * (1 + 0.24 * sw),
      lift: sw,
    };
  }

  function clearCards() {
    for (const c of folders) {
      c.count = 0;
      c.next = 0;
    }
  }

  function toPile() {
    for (const p of prints) {
      if (p.where !== "hidden") p.where = "pile";
      p.card = -1;
      p.slot = -1;
      p.f = null;
      p.launchAt = -1;
      p.landT = -9;
    }
    clearCards();
  }

  function place() {
    toPile();
    for (const p of prints) {
      p.where = "pile";
      p.popT = -9;
      if (p.dest >= 0) {
        p.where = "card";
        p.card = p.dest;
        p.slot = folders[p.dest].next++;
      }
    }
    for (const c of folders) c.count = c.total;
    phase = "sorted";
    pack.x = 1;
    pack.v = 0;
  }

  function beginSort() {
    const list: Print[] = [];
    for (const p of prints) {
      if (p.where === "hidden") {
        p.where = "pile";
        p.popT = -9;
      }
      if (p.where === "pile" && p.dest >= 0) list.push(p);
    }
    for (let k = list.length - 1; k > 0; k--) {
      const j = Math.floor(rs() * (k + 1));
      [list[k], list[j]] = [list[j], list[k]];
    }
    const m = list.length;
    const total = m > 1 ? 3.7 * Math.pow(m / N, 0.6) : 0;
    sortStart = T;
    lastLand = T;
    phase = "sorting";
    list.forEach((p, k) => (p.launchAt = T + (m > 1 ? total * Math.pow(k / (m - 1), 0.55) : 0)));
  }

  function finish() {
    phase = "sorted";
    for (const c of folders) c.count = c.total;
    const secs = Math.max(0, lastLand - sortStart);
    const cb = onDone;
    onDone = null;
    cb?.(secs);
  }

  const api: SortScene = {
    phase: () => phase,
    shiftNow: () => shiftS.x,
    load(n) {
      N = n;
      const perm = Array.from({ length: n }, (_, i) => i);
      for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(rs() * (i + 1));
        [perm[i], perm[j]] = [perm[j], perm[i]];
      }
      prints = perm.map((pi, id) => ({ id, w: 0, pi, pi2: 0, tilt: (rs() * 2 - 1) * 0.262, where: "hidden", ready: false, dest: -1, card: -1, slot: -1, f: null, launchAt: -1, lift: { x: 0, v: 0 }, landT: -9, popT: -9 }));
      api.reset();
    },
    ready(i) {
      if (prints[i]) prints[i].ready = true;
    },
    reset() {
      for (const p of prints) {
        p.where = "hidden";
        p.card = -1;
        p.f = null;
        p.launchAt = -1;
        p.lift.x = 0;
      }
      phase = "empty";
      folders = [];
      stay = N;
      cardsOn = 0;
      cardsA.x = 0;
      shiftOn = 0;
      shiftS.x = 0;
      pack.x = 0;
      doneOn = 0;
      doneA.x = 0;
      applyP = 0;
      fade = 1;
      onDone = null;
    },
    reveal(frac) {
      const k = Math.floor(frac * N + 1e-6);
      let any = false;
      for (const p of prints) {
        if (p.where === "hidden" && p.ready && p.pi < k) {
          p.where = "pile";
          p.popT = rm() ? -9 : T;
          any = true;
        }
      }
      if (any && phase === "empty") phase = "pile";
    },
    showAll() {
      for (const p of prints) {
        if (p.where === "hidden") {
          p.where = "pile";
          p.popT = -9;
        }
      }
      if (phase === "empty" && N) phase = "pile";
    },
    setPlan(model) {
      const sorted = phase === "sorted" || phase === "sorting";
      folders = model.cards.map((c) => ({ ...c, count: 0, next: 0, bump: { x: 0, v: 0 } }));
      moved = model.moved;
      const staying: Print[] = [];
      prints.forEach((p, k) => {
        p.dest = model.dests[k] ?? -1;
        p.w = model.weights[k] ?? 0;
        if (p.dest < 0) staying.push(p);
      });
      staying.sort((a, b) => a.pi - b.pi).forEach((p, k) => (p.pi2 = k));
      stay = staying.length;
      onDone = null;
      if (sorted) {
        place();
        fade = 0.2;
      } else {
        toPile();
        if (phase !== "empty") phase = "pile";
      }
    },
    place,
    play(cb) {
      onDone = cb ?? null;
      if (rm()) {
        place();
        fade = 0.2;
        lastLand = sortStart = T;
        finish();
        return;
      }
      if (phase === "sorted" || phase === "sorting") return api.gather(beginSort, true);
      beginSort();
    },
    skip() {
      if (phase !== "sorting" && phase !== "gather") return;
      afterGather = null;
      place();
      finish();
    },
    gather(then, keepDone) {
      if (!keepDone) onDone = null;
      if (rm()) {
        toPile();
        phase = N ? "pile" : "empty";
        pack.x = 0;
        fade = 0.2;
        then?.();
        return;
      }
      const L = lay ?? L0();
      let end = T;
      phase = "gather";
      afterGather = then ?? null;
      for (const pr of prints) {
        pr.launchAt = -1;
        if (pr.where === "card" || pr.where === "fly") {
          const from = pr.where === "fly" ? flyPose(pr, L) : pr.slot >= L.cap ? slotPos(pr.card, pr.slot, L) : null;
          const t0 = T + rs() * 0.3;
          pr.where = "fly";
          pr.f = { t0, dur: 0.58, toCard: false, sign: (rs() < 0.5 ? -1 : 1) * (0.3 + rs() * 0.5), from };
          end = Math.max(end, t0 + 0.58);
        }
      }
      clearCards();
      gatherEnd = end;
    },
    cards: (on) => void (cardsOn = on ? 1 : 0),
    shift(on, snap) {
      shiftOn = on ? 1 : 0;
      if (snap) {
        shiftS.x = shiftOn;
        shiftS.v = 0;
        cardsA.x = cardsOn;
        cardsA.v = 0;
      }
    },
    done(on) {
      doneOn = on ? 1 : 0;
      if (on && !rm()) doneA.v = 3;
    },
    pointer(x, y, inside) {
      ptr.x = x;
      ptr.y = y;
      ptr.inside = inside;
    },
    setProgress: (p) => void (applyP = p),
    setLabels(l) {
      if (l.caption !== undefined) caption = l.caption;
      if (l.doneTag !== undefined) doneTag = l.doneTag;
      if (l.showNew !== undefined) showNew = l.showNew;
    },
    step(dt) {
      const L = lay ?? L0();
      const still = rm();
      let busy = false;
      let anyPile = false;
      let anyFly = false;
      T += dt;
      if (fade < 1) {
        fade = Math.min(1, fade + dt / 0.22);
        busy = true;
      }
      if (phase === "gather" && T >= gatherEnd) {
        phase = "pile";
        const then = afterGather;
        afterGather = null;
        then?.();
      }
      for (const pr of prints) {
        if (pr.where === "pile") {
          anyPile = true;
          if (T - pr.popT < 0.5) busy = true;
          if (pr.launchAt >= 0 && T >= pr.launchAt) {
            pr.where = "fly";
            pr.card = pr.dest;
            pr.slot = folders[pr.dest].next++;
            pr.f = { t0: pr.launchAt, dur: 0.7, toCard: true, sign: L.ph ? (rs() < 0.5 ? -1 : 1) * (0.4 + rs() * 0.6) : rs() < 0.82 ? -(0.45 + rs() * 0.7) : 0.35, from: null };
            pr.launchAt = -1;
            anyFly = true;
            continue;
          }
          let target = 0;
          if (ptr.inside && !still) {
            const pp = pilePos(pr, L);
            const q = c01(1 - Math.hypot(ptr.x - pp.x, ptr.y - pp.y) / (L.psize * 1.6));
            target = q * q * (3 - 2 * q);
          }
          if ((pr.lift.x !== target || pr.lift.v !== 0) && spring(pr.lift, target, 260, 24, dt)) busy = true;
        } else if (pr.where === "fly") {
          anyFly = true;
          if (T >= pr.f!.t0 + pr.f!.dur) {
            if (pr.f!.toCard) {
              pr.where = "card";
              pr.landT = T;
              lastLand = pr.f!.t0 + pr.f!.dur;
              const c = folders[pr.card];
              if (c) {
                c.count = Math.min(c.total, c.count + pr.w);
                c.bump.v += 7;
              }
            } else {
              pr.where = "pile";
              pr.card = -1;
              pr.slot = -1;
              pr.lift.x = 0;
              pr.lift.v = 0;
            }
            pr.f = null;
          }
        } else if (pr.where === "card" && T - pr.landT < 0.25) busy = true;
      }
      if (phase === "sorting" && !anyFly && !prints.some((p) => p.where === "pile" && p.launchAt >= 0)) finish();
      if (anyPile && !still) phi += dt * 0.05;
      let lx = 0;
      let ly = 0;
      if (ptr.inside && anyPile && !still) {
        const vx = ptr.x - L.pile.x;
        const vy = ptr.y - L.pile.y;
        const vl = Math.hypot(vx, vy) || 1;
        const m = c01(vl / (L.pile.r * 2.5)) * 9;
        lx = (vx / vl) * m;
        ly = (vy / vl) * m;
      }
      if (spring(lean.x, lx, 50, 12, dt)) busy = true;
      if (spring(lean.y, ly, 50, 12, dt)) busy = true;
      for (const c of folders) if (spring(c.bump, 0, 380, 17, dt)) busy = true;
      if (still) {
        cardsA.x = cardsOn;
        shiftS.x = shiftOn;
        pack.x = phase === "sorted" ? 1 : 0;
        doneA.x = doneOn;
      } else {
        if (spring(cardsA, cardsOn, 150, 22, dt)) busy = true;
        if (spring(shiftS, shiftOn, 120, 20, dt)) busy = true;
        if (spring(pack, phase === "sorted" ? 1 : 0, 110, 18, dt)) busy = true;
        if (spring(doneA, doneOn, 190, 15, dt)) busy = true;
      }
      return busy || phase === "sorting" || phase === "gather" || (anyPile && !still && phase !== "empty");
    },
    render() {
      const L = L0();
      const P = opts.palette();
      const n = folders.length;
      const still = rm();
      g.setTransform(L.k, 0, 0, L.k, 0, 0);
      g.clearRect(0, 0, L.w, L.h);
      if (opts.fillBackground) {
        g.fillStyle = P.tint;
        g.fillRect(0, 0, L.w, L.h);
      }
      g.save();
      g.strokeStyle = P.lineStrong;
      g.lineWidth = 1.6;
      g.lineCap = "round";
      g.setLineDash([0.5, 7]);
      g.beginPath();
      g.arc(L.pile.x, L.pile.y, L.pile.r * 0.9, 0, Math.PI * 2);
      g.stroke();
      g.restore();

      const ca = c01(cardsA.x);
      if (ca > 0.01) {
        const grow = Math.max(0, doneA.x - 1) * 0.6;
        for (let k = 0; k < n; k++) {
          const cd = L.cards[k];
          const c = folders[k];
          const pop = (still ? 1 : 0.94 + 0.06 * c01(cardsA.x * 1.2 - k * 0.02)) + grow;
          g.save();
          g.globalAlpha = ca;
          g.translate(cd.x + L.cw / 2, cd.y + L.ch / 2);
          g.scale(pop, pop);
          g.translate(-cd.x - L.cw / 2, -cd.y - L.ch / 2);
          g.shadowColor = `rgba(${P.shadow},${P.shadowA * 0.75})`;
          g.shadowBlur = 14 * L.k;
          g.shadowOffsetY = 4 * L.k;
          g.fillStyle = P.surface;
          rr(g, cd.x, cd.y, L.cw, L.ch, L.rad);
          g.fill();
          g.shadowColor = "transparent";
          g.shadowBlur = 0;
          g.shadowOffsetY = 0;
          g.strokeStyle = P.line;
          g.lineWidth = 1;
          g.stroke();
          g.fillStyle = P.ink;
          g.textBaseline = "middle";
          g.textAlign = "left";
          g.font = `600 ${L.fsName}px ${FONT}`;
          if (L.two) {
            drawIcon(g, P, "folder", cd.x + L.pad + L.icon / 2, cd.y + L.pad + L.icon / 2 + 4, L.icon);
            fitText(g, c.name, cd.x + L.pad, cd.y + L.pad + 27, L.cw - 2 * L.pad);
          } else {
            const hy = cd.y + L.pad + L.head / 2;
            drawIcon(g, P, "folder", cd.x + L.pad + L.icon / 2, hy, L.icon);
            fitText(g, c.name, cd.x + L.pad + L.icon + 6, hy + L.fsName * 0.06, L.cw - 2 * L.pad - L.icon - 6);
          }
          g.restore();
        }
      }

      for (const pr of prints) {
        if (pr.where !== "card" || pr.slot >= L.cap || !L.cards[pr.card]) continue;
        const po = slotPos(pr.card, pr.slot, L);
        const q = c01((T - pr.landT) / 0.22);
        opts.pen(g, pr.id, po.x, po.y, po.size * (1 + 0.14 * (1 - q) * (1 - q)), 0, 0, fade * ca);
      }

      if (ca > 0.01) {
        let cum = 0;
        for (let k = 0; k < n; k++) {
          const c = folders[k];
          const cd = L.cards[k];
          cum += c.total;
          const isDone = applyP > 0 && moved > 0 && applyP >= cum / moved - 1e-6;
          const label = isDone ? (L.two ? " " : doneTag) : showNew && c.isNew ? "New" : "";
          if (label) {
            g.save();
            g.globalAlpha = ca;
            g.font = `600 ${L.fsBadge}px ${FONT}`;
            const th = Math.round(L.fsBadge * 1.75);
            const ic = isDone ? L.fsBadge : 0;
            const tw = label === " " ? th : g.measureText(label).width + L.fsBadge * 1.1 + (ic ? ic + 3 : 0);
            const tx = cd.x + L.pad - 2;
            const ty = cd.y - th / 2 + 1;
            g.fillStyle = P.surface;
            rr(g, tx, ty, tw, th, th / 2);
            g.fill();
            g.strokeStyle = isDone ? P.green : P.lineStrong;
            g.lineWidth = 1;
            g.stroke();
            if (ic) drawIcon(g, P, "tick", label === " " ? tx + th / 2 : tx + L.fsBadge * 0.55 + ic / 2, ty + th / 2, ic);
            g.fillStyle = isDone ? P.green : P.link;
            g.textAlign = "left";
            g.textBaseline = "middle";
            g.fillText(label, tx + L.fsBadge * 0.55 + (ic ? ic + 3 : 0), ty + th / 2 + L.fsBadge * 0.07);
            g.restore();
          }
          if (c.count > 0) {
            g.save();
            g.font = `600 ${L.fsBadge}px ${FONT}`;
            const text = fmt(c.count);
            const bh = Math.round(L.fsBadge * 1.75);
            const bw = Math.max(bh, g.measureText(text).width + L.fsBadge * 1.05);
            const sc = 1 + clamp(c.bump.x, -0.2, 0.5);
            g.translate(cd.x + L.cw - bw / 2 + L.stick, cd.y + 1);
            g.scale(sc, sc);
            g.globalAlpha = fade * ca;
            g.fillStyle = P.ink;
            rr(g, -bw / 2, -bh / 2, bw, bh, bh / 2);
            g.fill();
            g.fillStyle = P.onInk;
            g.textAlign = "center";
            g.textBaseline = "middle";
            g.fillText(text, 0, L.fsBadge * 0.07);
            g.restore();
          }
        }
      }

      if (phase === "empty") return;
      const pile = prints.filter((p) => p.where === "pile");
      const fly = prints.filter((p) => p.where === "fly");
      pile.sort((a, b) => {
        const la = a.lift.x > 0.03 ? 1 : 0;
        const lb = b.lift.x > 0.03 ? 1 : 0;
        return la - lb || (la ? a.lift.x - b.lift.x : a.pi - b.pi);
      });
      for (const pr of pile) {
        const po = pilePos(pr, L);
        const ps = eBack(c01((T - pr.popT) / 0.42), 2.4);
        if (ps <= 0) continue;
        opts.pen(g, pr.id, po.x, po.y, po.size * ps * (1 + 0.24 * pr.lift.x), po.rot, pr.lift.x, fade * c01(ps * 3));
      }
      if (caption && pack.x > 0.02 && stay > 0 && stay < N) {
        const a = c01(pack.x) * ca;
        const fs = L.fsPill;
        g.save();
        g.globalAlpha = a;
        g.translate(L.pile.x, Math.min(L.pile.y + Math.max(L.psize, L.rmax * Math.sqrt(stay / N)) + L.psize * 0.6 + 22, L.capMaxY));
        g.font = `600 ${fs}px ${FONT}`;
        const tw = g.measureText(caption).width;
        const ic = fs * 1.15;
        const h = Math.round(fs * 2.5);
        const pl = fs * 0.85;
        const w = pl + ic + fs * 0.5 + tw + fs;
        g.shadowColor = `rgba(${P.shadow},${P.shadowA})`;
        g.shadowBlur = 12 * L.k;
        g.shadowOffsetY = 3 * L.k;
        g.fillStyle = P.surface;
        rr(g, -w / 2, -h / 2, w, h, h / 2);
        g.fill();
        g.shadowColor = "transparent";
        g.shadowBlur = 0;
        g.shadowOffsetY = 0;
        g.strokeStyle = P.line;
        g.lineWidth = 1;
        g.stroke();
        drawIcon(g, P, "folder", -w / 2 + pl + ic / 2, 0, ic);
        g.fillStyle = P.ink;
        g.textBaseline = "middle";
        g.textAlign = "left";
        g.fillText(caption, -w / 2 + pl + ic + fs * 0.5, fs * 0.06);
        g.restore();
      }
      for (const pr of fly) {
        const f = pr.f!;
        if (T < f.t0) {
          if (!f.from && pr.slot >= L.cap) continue;
          const po = f.from ?? slotPos(pr.card, pr.slot, L);
          opts.pen(g, pr.id, po.x, po.y, po.size, po.rot || 0, 0, 1);
          continue;
        }
        const po = flyPose(pr, L);
        opts.pen(g, pr.id, po.x, po.y, po.size, po.rot, po.lift ?? 0, 1);
      }
      const da = c01(doneA.x);
      if (da > 0.01) {
        const rc = Math.min(40, L.pile.r * 0.36) * (0.5 + 0.5 * doneA.x);
        g.save();
        g.globalAlpha = da;
        g.shadowColor = `rgba(${P.shadow},${P.shadowA})`;
        g.shadowBlur = 16 * L.k;
        g.shadowOffsetY = 4 * L.k;
        g.fillStyle = P.surface;
        g.beginPath();
        g.arc(L.pile.x, L.pile.y, rc, 0, Math.PI * 2);
        g.fill();
        g.shadowColor = "transparent";
        g.shadowBlur = 0;
        g.shadowOffsetY = 0;
        g.strokeStyle = P.green;
        g.lineWidth = 2;
        g.beginPath();
        g.arc(L.pile.x, L.pile.y, rc, 0, Math.PI * 2);
        g.stroke();
        drawIcon(g, P, "tick", L.pile.x, L.pile.y, rc * 1.15);
        g.restore();
      }
    },
  };
  return api;
}
