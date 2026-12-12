"use client";

import type { Thumb } from "./facts-reader";

export type SceneTile = { id: string; thumb?: Thumb; label: string; hue: number };
export type Rect = { x: number; y: number; w: number; h: number };

type TileState = {
  t: SceneTile;
  i: number;
  tilt: number;
  state: "wait" | "pop" | "pile" | "fly" | "landed" | "stay";
  appearAt: number;
  launchAt: number;
  card: number | null;
  slot: number;
  p0: [number, number];
  pc: [number, number];
  rot0: number;
  s0: number;
};

export type SceneOptions = {
  pile: () => Rect;
  card: (i: number) => Rect | null;
  onLand?: (card: number, landed: number, of: number) => void;
  onDone?: () => void;
  reduced?: () => boolean;
  decorate?: (g: CanvasRenderingContext2D, time: number) => void;
  background?: string;
  cell?: number;
};

const BASE = 56;
const POP_MS = 380;
const FLY_MS = 780;
const SPREAD_MS = 3600;
const PILE_SPEED = 0.00004;
const GOLDEN = 2.399963;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const easeOutBack = (t: number) => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2);
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export function createSortScene(canvas: HTMLCanvasElement, opts: SceneOptions) {
  const g = canvas.getContext("2d")!;
  let tiles: TileState[] = [];
  let raf = 0;
  let alive = true;
  let width = 0;
  let height = 0;
  let sorting = false;
  let sortStart = 0;
  let landedPerCard = new Map<number, number>();
  let landedOrder: TileState[] = [];
  let tilesPerCard = new Map<number, number>();
  const sprites = new Map<string, HTMLCanvasElement>();
  let rng = 1;
  const rand = (a: number, b: number) => {
    rng = (rng * 16807) % 2147483647;
    return a + ((rng - 1) / 2147483646) * (b - a);
  };
  const t0 = performance.now();
  let manual: number | null = null;
  const now = () => manual ?? performance.now();

  function size() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = canvas.getBoundingClientRect();
    width = r.width || canvas.width;
    height = r.height || canvas.height;
    if (r.width) {
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
    }
    const scale = r.width ? dpr : 1;
    g.setTransform(scale, 0, 0, scale, 0, 0);
  }

  function sprite(t: SceneTile): CanvasImageSource {
    if (t.thumb) return t.thumb;
    const key = `${t.label}:${t.hue}`;
    let s = sprites.get(key);
    if (!s) {
      s = document.createElement("canvas");
      s.width = s.height = 96;
      const c = s.getContext("2d")!;
      c.fillStyle = `hsl(${t.hue} 32% 90%)`;
      c.fillRect(0, 0, 96, 96);
      c.fillStyle = `hsl(${t.hue} 45% 32%)`;
      c.font = "600 26px Inter, ui-sans-serif, system-ui, sans-serif";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(t.label.slice(0, 4).toUpperCase(), 48, 50);
      sprites.set(key, s);
    }
    return s;
  }

  const pileGeo = () => {
    const p = opts.pile();
    const n = Math.max(1, tiles.length);
    const R = Math.max(30, Math.min(p.w, p.h) / 2 - BASE * 0.4);
    const c = Math.min(BASE * 0.62, R / Math.sqrt(n));
    return { cx: p.x + p.w / 2, cy: p.y + p.h / 2, c, scale: Math.max(0.2, Math.min(1, c / (BASE * 0.62))) };
  };

  function pilePos(t: TileState, th: number, geo: ReturnType<typeof pileGeo>): [number, number] {
    const r = geo.c * Math.sqrt(t.i + 0.5);
    const a = t.i * GOLDEN + th;
    return [geo.cx + r * Math.cos(a), geo.cy + r * Math.sin(a)];
  }

  // Cards show a grid of readable thumbnails; once it is full, later files stack on top.
  function slotPos(card: number, slot: number) {
    const r = opts.card(card);
    if (!r) return null;
    const want = opts.cell ?? 26;
    const n = tilesPerCard.get(card) ?? 1;
    const fitCols = Math.max(1, Math.floor(r.w / want));
    const fitRows = Math.max(1, Math.floor(r.h / want));
    if (n > fitCols * fitRows) {
      const cap = fitCols * fitRows;
      const cell = Math.min(r.w / fitCols, r.h / fitRows);
      const k = slot % cap;
      const layer = Math.floor(slot / cap);
      const nudge = layer ? (((layer * 37) % 7) - 3) * cell * 0.03 : 0;
      return { x: r.x + (k % fitCols) * cell + cell / 2 + nudge, y: r.y + Math.floor(k / fitCols) * cell + cell / 2 - nudge, s: (cell * 0.9) / BASE };
    }
    let best = 0;
    let cols = 1;
    for (let c = 1; c <= n; c++) {
      const size = Math.min(r.w / c, r.h / Math.ceil(n / c));
      if (size > best) {
        best = size;
        cols = c;
      }
    }
    const cell = Math.min(best, want);
    return { x: r.x + (slot % cols) * cell + cell / 2, y: r.y + Math.floor(slot / cols) * cell + cell / 2, s: (cell * 0.9) / BASE };
  }

  function draw(t: TileState, x: number, y: number, rot: number, s: number, alpha = 1) {
    const size = BASE * s;
    if (size < 0.5) return;
    const cos = Math.cos((rot * Math.PI) / 180);
    const sin = Math.sin((rot * Math.PI) / 180);
    const dpr = canvas.width / (width || 1);
    g.setTransform(cos * dpr, sin * dpr, -sin * dpr, cos * dpr, x * dpr, y * dpr);
    g.globalAlpha = alpha;
    g.fillStyle = "#fff";
    const pad = Math.max(1, size * 0.05);
    g.fillRect(-size / 2 - pad, -size / 2 - pad, size + pad * 2, size + pad * 2);
    g.drawImage(sprite(t.t), -size / 2, -size / 2, size, size);
  }

  function frame() {
    if (!alive) return;
    const time = now();
    const th = (time - t0) * PILE_SPEED;
    const thDeg = (th * 180) / Math.PI;
    const geo = pileGeo();
    const reduced = opts.reduced?.() ?? false;
    const dpr = canvas.width / (width || 1);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.globalAlpha = 1;
    if (opts.background) {
      g.fillStyle = opts.background;
      g.fillRect(0, 0, width, height);
    } else g.clearRect(0, 0, width, height);
    if (opts.decorate) {
      opts.decorate(g, time);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.globalAlpha = 1;
    }
    for (const t of landedOrder) {
      const target = slotPos(t.card!, t.slot);
      if (target) draw(t, target.x, target.y, 0, target.s);
    }
    let flying = 0;
    for (const t of tiles) {
      if (t.state === "wait") {
        if (time < t.appearAt) continue;
        t.state = reduced ? "pile" : "pop";
      }
      if (t.state === "pop") {
        const k = clamp01((time - t.appearAt) / POP_MS);
        const [x, y] = pilePos(t, th, geo);
        draw(t, x, y, t.tilt + thDeg, geo.scale * easeOutBack(k));
        if (k >= 1) t.state = "pile";
        continue;
      }
      if (t.state === "pile" || t.state === "stay") {
        const [x, y] = pilePos(t, reduced ? 0 : th, geo);
        if (sorting && t.card !== null && time >= t.launchAt) {
          const target = slotPos(t.card, t.slot);
          if (target) {
            if (reduced) {
              land(t);
              continue;
            }
            const dx = target.x - x;
            const dy = target.y - y;
            const dist = Math.hypot(dx, dy) || 1;
            const bend = (rand(0, 1) < 0.5 ? -1 : 1) * dist * rand(0.16, 0.32);
            t.p0 = [x, y];
            t.pc = [(x + target.x) / 2 + (-dy / dist) * bend, (y + target.y) / 2 + (dx / dist) * bend - dist * 0.08];
            t.rot0 = ((((t.tilt + thDeg) % 360) + 540) % 360) - 180;
            t.s0 = geo.scale;
            t.state = "fly";
          } else {
            land(t);
            continue;
          }
        } else {
          draw(t, x, y, t.tilt + (reduced ? 0 : thDeg), geo.scale, t.state === "stay" ? 0.45 : 1);
          continue;
        }
      }
      if (t.state === "fly") {
        flying++;
        const target = slotPos(t.card!, t.slot);
        if (!target) {
          land(t);
          continue;
        }
        const k = clamp01((time - t.launchAt) / FLY_MS);
        const e = easeInOutCubic(k);
        const u = 1 - e;
        const x = u * u * t.p0[0] + 2 * u * e * t.pc[0] + e * e * target.x;
        const y = u * u * t.p0[1] + 2 * u * e * t.pc[1] + e * e * target.y;
        const sc = (t.s0 + (target.s - t.s0) * e) * (1 + 0.22 * Math.sin(Math.PI * e));
        draw(t, x, y, t.rot0 * u, sc);
        if (k >= 1) land(t);
        continue;
      }
    }
    if (sorting && !flying && tiles.every((t) => t.state === "landed" || t.state === "stay" || t.card === null)) {
      if (time - sortStart > 50 || reduced) {
        sorting = false;
        opts.onDone?.();
      }
    }
    if (manual === null) raf = requestAnimationFrame(frame);
  }

  function land(t: TileState) {
    t.state = "landed";
    landedOrder.push(t);
    const c = t.card!;
    const n = (landedPerCard.get(c) ?? 0) + 1;
    landedPerCard.set(c, n);
    opts.onLand?.(c, n, tilesPerCard.get(c) ?? n);
  }

  const onResize = () => size();
  window.addEventListener("resize", onResize);
  size();
  raf = requestAnimationFrame(frame);

  return {
    load(list: SceneTile[], spreadMs = 1200) {
      const start = now();
      const from = tiles.length;
      list.forEach((t, k) => {
        tiles.push({ t, i: from + k, tilt: rand(-15, 15), state: "wait", appearAt: start + spreadMs * Math.pow(k / Math.max(1, list.length), 0.85), launchAt: Infinity, card: null, slot: 0, p0: [0, 0], pc: [0, 0], rot0: 0, s0: 1 });
      });
    },
    clear() {
      tiles = [];
      sorting = false;
      landedPerCard = new Map();
      landedOrder = [];
      tilesPerCard = new Map();
    },
    sort(cardOf: (id: string) => number | null) {
      const start = now();
      sortStart = start;
      landedPerCard = new Map();
      landedOrder = [];
      tilesPerCard = new Map();
      const order = tiles.slice();
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(rand(0, i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      const moving = order.filter((t) => (t.card = cardOf(t.t.id)) !== null);
      moving.forEach((t, k) => {
        const c = t.card!;
        t.slot = tilesPerCard.get(c) ?? 0;
        tilesPerCard.set(c, t.slot + 1);
        t.launchAt = start + SPREAD_MS * Math.sqrt(moving.length > 1 ? k / (moving.length - 1) : 0);
        t.state = t.state === "landed" ? "pile" : t.state;
      });
      for (const t of tiles) if (t.card === null) t.state = "stay";
      sorting = true;
    },
    reset() {
      const start = now();
      sorting = false;
      landedPerCard = new Map();
      landedOrder = [];
      tilesPerCard = new Map();
      tiles.forEach((t, k) => {
        t.state = "wait";
        t.card = null;
        t.launchAt = Infinity;
        t.appearAt = start + (k / Math.max(1, tiles.length)) * 900;
      });
    },
    skip() {
      for (const t of tiles) if (t.card !== null && t.state !== "landed") land(t);
    },
    resize: size,
    // Drives time by hand, for recording a video frame by frame.
    step(at: number) {
      manual = at;
      frame();
    },
    get count() {
      return tiles.length;
    },
    cards() {
      return [...tilesPerCard.keys()];
    },
    destroy() {
      alive = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
    },
  };
}

export type SortScene = ReturnType<typeof createSortScene>;
export const SORT_SECONDS = (SPREAD_MS + FLY_MS) / 1000;
