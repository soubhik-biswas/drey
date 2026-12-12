"use client";

import { ATLAS_COLS, FOLDERS, PALETTES, PHOTO_SIZE, c01, clamp, eBack, eInOut, eOut, lerp, paintAtlas, photoSpecs, rng, rr, spring, wrapPi, type Palette, type Spring } from "./art";

type G = CanvasRenderingContext2D;
type Half = "" | "l" | "r";
type Pos = { x: number; y: number };
type Pose = { x: number; y: number; rot: number; size: number };
type Loop = { running: boolean; paused: boolean; visible: boolean; wake: () => void; stop: () => void };
type Scene = { loop: Loop; render: () => void; restart: () => void };

export type WelcomeStage = {
  setTheme: (t: "light" | "dark") => void;
  destroy: () => void;
};

// Below this width the halves stack and the scenes switch to their phone layouts.
export const PHONE_BELOW = 700;
const SORTED_NOTE = "Sorted in 4.4 s · sample photos";

// With solo, only the drive half runs and it fills the stage; the other half's elements stay hidden.
export function createWelcomeStage(stage: HTMLElement, opts: { theme: "light" | "dark"; solo?: boolean }): WelcomeStage {
  const solo = !!opts.solo;
  const doc = stage.ownerDocument;
  const win = doc.defaultView ?? window;
  const q = <T extends Element>(n: string) => stage.querySelector<T>(`[data-w="${n}"]`)!;
  const el = {
    halfL: q<HTMLElement>("half-l"),
    halfR: q<HTMLElement>("half-r"),
    cvL: q<HTMLCanvasElement>("cv-l"),
    cvR: q<HTMLCanvasElement>("cv-r"),
    ctlL: q<HTMLElement>("ctl-l"),
    ctlR: q<HTMLElement>("ctl-r"),
    pauseL: q<HTMLButtonElement>("pause-l"),
    pauseR: q<HTMLButtonElement>("pause-r"),
    sort: q<HTMLButtonElement>("sort"),
    replay: q<HTMLButtonElement>("replay"),
  };
  let dead = false;
  let tabHidden = doc.hidden;
  const offs: (() => void)[] = [];
  const on = (t: EventTarget, ev: string, fn: EventListener, o?: AddEventListenerOptions) => {
    t.addEventListener(ev, fn, o);
    offs.push(() => t.removeEventListener(ev, fn, o));
  };

  let P: Palette = PALETTES[opts.theme];
  const mqRM = win.matchMedia("(prefers-reduced-motion: reduce)");
  let rm = mqRM.matches;
  const FONT = win.getComputedStyle(stage).fontFamily || "Inter, system-ui, sans-serif";

  const specs = photoSpecs();
  const N = specs.length;
  const atlas = paintAtlas(doc, specs);
  const shadowSprite = doc.createElement("canvas");
  function buildShadow() {
    shadowSprite.width = shadowSprite.height = 96;
    const s = shadowSprite.getContext("2d")!;
    s.clearRect(0, 0, 96, 96);
    s.shadowColor = `rgb(${P.shadow})`;
    s.shadowBlur = 13;
    // The square is drawn off-canvas so only its blurred shadow lands in the sprite.
    s.shadowOffsetX = 300;
    s.fillStyle = "#000";
    s.fillRect(-300 + 26, 26, 44, 44);
  }
  buildShadow();

  function drawPrint(g: G, id: number, x: number, y: number, size: number, rot: number, lift: number, alpha: number) {
    if (alpha <= 0.004 || size <= 0.5) return;
    lift = Math.min(lift, 1.5);
    const h = size / 2;
    const d = size * (1.9 + 0.42 * lift);
    const oy = size * (0.05 + 0.1 * lift);
    g.save();
    g.translate(x, y);
    if (rot) g.rotate(rot);
    g.globalAlpha = Math.min(1, P.shadowA * (1 + 0.55 * lift)) * alpha;
    g.drawImage(shadowSprite, -d / 2, -d / 2 + oy, d, d);
    g.globalAlpha = alpha;
    g.fillStyle = P.print;
    rr(g, -h, -h, size, size, Math.max(1, size * 0.045));
    g.fill();
    const b = Math.max(1, size * 0.065);
    g.drawImage(atlas, (id % ATLAS_COLS) * PHOTO_SIZE, Math.floor(id / ATLAS_COLS) * PHOTO_SIZE, PHOTO_SIZE, PHOTO_SIZE, -h + b, -h + b, size - 2 * b, size - 2 * b);
    g.restore();
  }

  function drawIcon(g: G, name: "folder" | "link" | "tick", cx: number, cy: number, z: number) {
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
    } else if (name === "link") {
      g.strokeStyle = P.link;
      g.lineWidth = Math.max(1.4, z * 0.13);
      g.rotate(-Math.PI / 4);
      rr(g, -z * 0.52, -z * 0.17, z * 0.6, z * 0.34, z * 0.17);
      g.stroke();
      rr(g, -z * 0.08, -z * 0.17, z * 0.6, z * 0.34, z * 0.17);
      g.stroke();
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

  function pillWidth(g: G, label: string, fs: number) {
    g.font = `600 ${fs}px ${FONT}`;
    return fs * 2.5 + g.measureText(label).width + fs;
  }

  function drawPill(g: G, cx: number, cy: number, label: string, icon: "link" | "tick", fs: number, a: number, sc: number) {
    if (a <= 0.01) return;
    const d = M.dpr;
    g.save();
    g.globalAlpha = c01(a);
    g.translate(cx, cy);
    g.scale(sc, sc);
    g.font = `600 ${fs}px ${FONT}`;
    const tw = g.measureText(label).width;
    const ic = fs * 1.15;
    const h = Math.round(fs * 2.5);
    const pl = fs * 0.85;
    const w = pl + ic + fs * 0.5 + tw + fs;
    g.shadowColor = `rgba(${P.shadow},${P.shadowA})`;
    g.shadowBlur = 12 * d;
    g.shadowOffsetY = 3 * d;
    g.fillStyle = P.surface;
    rr(g, -w / 2, -h / 2, w, h, h / 2);
    g.fill();
    g.shadowColor = "transparent";
    g.shadowBlur = 0;
    g.shadowOffsetY = 0;
    g.strokeStyle = P.line;
    g.lineWidth = 1;
    g.stroke();
    drawIcon(g, icon, -w / 2 + pl + ic / 2, 0, ic);
    g.fillStyle = P.ink;
    g.textBaseline = "middle";
    g.textAlign = "left";
    g.fillText(label, -w / 2 + pl + ic + fs * 0.5, fs * 0.06);
    g.restore();
  }

  const M = { W: 0, H: 0, mode: "", dpr: 1, panelW: 0, panelH: 0, visL: 0, visR: 0 };
  const split: Spring = { x: 0.5, v: 0 };
  let splitTarget = 0.5;
  let splitRaf = 0;
  let splitLast = 0;
  let active = "?";
  let hoverHalf: Half = "";
  let kbHalf: Half = "";

  // Each half is 60% wide; the right one slides so the visible split runs from 44/56 to 56/44.
  function applySplit() {
    if (M.mode === "phone" || solo) {
      M.visL = M.visR = M.W;
      el.halfR.style.transform = "";
      el.ctlL.style.transform = "";
      el.ctlR.style.transform = "";
      return;
    }
    M.visL = (0.44 + 0.12 * split.x) * M.W;
    M.visR = M.W - M.visL;
    el.halfR.style.transform = `translate3d(${(0.12 * split.x * M.W).toFixed(2)}px,0,0)`;
    el.ctlL.style.transform = `translate3d(${(-(M.panelW - M.visL)).toFixed(2)}px,0,0)`;
    el.ctlR.style.transform = `translate3d(${(-(M.panelW - M.visR)).toFixed(2)}px,0,0)`;
  }

  function splitFrame(now: number) {
    splitRaf = 0;
    if (dead) return;
    const dt = splitLast ? Math.min(0.05, (now - splitLast) / 1000) : 1 / 60;
    splitLast = now;
    const moving = spring(split, splitTarget, 150, 21, dt);
    applySplit();
    if (!drive.loop.running) drive.render();
    if (!organise.loop.running) organise.render();
    if (moving) splitRaf = requestAnimationFrame(splitFrame);
  }

  function setActive() {
    const a: Half = M.mode === "phone" || solo ? "" : hoverHalf || kbHalf || "";
    if (a === active) return;
    active = a;
    stage.dataset.active = a;
    stage.dataset.primary = a || "l";
    splitTarget = a === "l" ? 1 : a === "r" ? 0 : 0.5;
    if (rm) {
      split.x = splitTarget;
      split.v = 0;
      applySplit();
      renderAll();
    } else if (!splitRaf) {
      splitLast = 0;
      splitRaf = requestAnimationFrame(splitFrame);
    }
  }

  function ptrPos(cv: HTMLCanvasElement, e: PointerEvent | MouseEvent): Pos {
    const r = cv.getBoundingClientRect();
    const k = r.width ? cv.clientWidth / r.width : 1;
    return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k };
  }

  function makeLoop(step: (dt: number) => boolean, render: () => void): Loop {
    let id = 0;
    let last = 0;
    const L: Loop = {
      running: false,
      paused: false,
      visible: true,
      wake() {
        if (L.running || dead || L.paused || !L.visible || tabHidden) return;
        L.running = true;
        last = 0;
        id = requestAnimationFrame(frame);
      },
      stop() {
        if (id) cancelAnimationFrame(id);
        id = 0;
        L.running = false;
      },
    };
    function frame(now: number) {
      id = 0;
      if (dead || L.paused || !L.visible || tabHidden) {
        L.running = false;
        return;
      }
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      const busy = step(dt);
      render();
      if (busy) id = requestAnimationFrame(frame);
      else L.running = false;
    }
    return L;
  }

  const drive = (() => {
    const cv = el.cvL;
    const g = cv.getContext("2d")!;
    let T = 0;
    let clk = 0;
    let cols = 9;
    let rows = 6;
    let n = 54;
    let lifts: Spring[] = [];
    let jit: { dx: number; rot: number }[] = [];
    let members: number[] = [];
    let memberK = new Map<number, number>();
    let hover = -1;
    let pop: { i: number; until: number } | null = null;
    const popA: Spring = { x: 0, v: 0 };
    let lay: ReturnType<typeof layout> | null = null;
    let tSettle = 0;
    let tLift = 0;
    let tGather = 0;
    let tPill = 0;
    let tDone = 0;
    const STAG = 0.026;
    const FALL = 0.8;
    const GDUR = 0.62;
    const GSTAG = 0.07;

    function setup() {
      const ph = M.mode === "phone";
      const r = rng(77);
      cols = ph ? 10 : 9;
      rows = ph ? 5 : 6;
      n = cols * rows;
      lifts = [];
      jit = [];
      for (let i = 0; i < n; i++) {
        lifts.push({ x: 0, v: 0 });
        jit.push({ dx: (r() - 0.5) * 70, rot: (r() - 0.5) * 0.8 });
      }
      const picks = [[0.5, 0.2], [0.12, 0.4], [0.88, 0.2], [0.25, 0.8], [0.62, 0.6], [0.75, 1]];
      members = [];
      memberK = new Map();
      picks.forEach(([fx, fy], k) => {
        const idx = Math.round(fy * (rows - 1)) * cols + Math.round(fx * (cols - 1));
        memberK.set(idx, k);
        members.push(idx);
      });
      tSettle = 0.15 + n * STAG + FALL;
      tLift = tSettle + 0.3;
      tGather = tLift + 0.55;
      tPill = tGather + 5 * GSTAG + GDUR + 0.08;
      tDone = tPill + 0.7;
      hover = -1;
      pop = null;
      popA.x = 0;
      popA.v = 0;
    }

    function layout() {
      const vis = M.visL;
      const H = M.panelH;
      const ph = M.mode === "phone";
      const k = ph ? 0.7 : clamp(vis / 640, 0.85, 1.2);
      const padX = ph ? 16 : 32;
      const top = ph ? 58 : 84;
      const textZone = ph ? 136 : 190;
      const cell = 40 * k;
      const gap = (ph ? 4 : 6) * k;
      const pad = (ph ? 8 : 12) * k;
      const head = (ph ? 16 : 22) * k;
      const aw = 3 * cell + 2 * gap + 2 * pad;
      const ah = 2 * cell + gap + 2 * pad + head;
      const at = H - (ph ? 64 : 82) - ah;
      const ax = vis - padX - aw;
      const wb = Math.min(H - textZone - (ph ? 10 : 16), at - (ph ? 10 : 14));
      const pitch = Math.max(8, Math.min((vis - 2 * padX) / cols, (wb - top) / rows, 76));
      return { ph, k, vis, cell, gap, pad, head, aw, ah, ax, at, pitch, size: pitch * 0.87, x0: (vis - cols * pitch) / 2, y0: top + (wb - top - rows * pitch) / 2, fs: ph ? 11 : 12 };
    }
    type Lay = ReturnType<typeof layout>;
    const home = (i: number, L: Lay) => ({ x: L.x0 + ((i % cols) + 0.5) * L.pitch, y: L.y0 + (Math.floor(i / cols) + 0.5) * L.pitch });
    const albumSlot = (k: number, L: Lay) => ({ x: L.ax + L.pad + (k % 3) * (L.cell + L.gap) + L.cell / 2, y: L.at + L.pad + L.head + Math.floor(k / 3) * (L.cell + L.gap) + L.cell / 2 });
    const fallOrder = (i: number) => (rows - 1 - Math.floor(i / cols)) * cols + (i % cols);

    function step(dt: number) {
      clk += dt;
      T += dt;
      let busy = T < tDone;
      for (let i = 0; i < n; i++) {
        const tg = i === hover && !rm ? 1 : 0;
        if ((lifts[i].x !== tg || lifts[i].v !== 0) && spring(lifts[i], tg, 420, 30, dt)) busy = true;
      }
      if (pop) {
        const showing = clk < pop.until ? 1 : 0;
        if (rm) {
          popA.x = clamp(popA.x + ((showing ? 1 : -1) * dt) / 0.15, 0, 1);
          popA.v = 0;
          if (showing || popA.x > 0) busy = true;
          else pop = null;
        } else {
          const mv = spring(popA, showing, 300, 24, dt);
          if (showing || mv) busy = true;
          else pop = null;
        }
      }
      return busy;
    }

    function render() {
      const L = (lay = layout());
      const d = M.dpr;
      g.setTransform(d, 0, 0, d, 0, 0);
      g.clearRect(0, 0, M.panelW, M.panelH);
      const top: { id: number; x: number; y: number; s: number; rot: number; lift: number; a: number; ring: number }[] = [];
      members.forEach((idx, k) => {
        const e = eInOut(c01((T - tGather - k * GSTAG) / GDUR));
        if (e <= 0) return;
        const h = home(idx, L);
        g.globalAlpha = e;
        g.fillStyle = P.sunken;
        rr(g, h.x - L.size / 2, h.y - L.size / 2, L.size, L.size, L.size * 0.08);
        g.fill();
        g.globalAlpha = 1;
      });
      for (let i = 0; i < n; i++) {
        if (memberK.has(i)) continue;
        const p = c01((T - 0.15 - fallOrder(i) * STAG) / FALL);
        if (p <= 0) continue;
        const h = home(i, L);
        const e = eBack(p, 0.9);
        const lf = lifts[i].x;
        const pp = pop && pop.i === i ? popA.x : 0;
        const it = { id: i, x: h.x + (1 - e) * jit[i].dx, y: lerp(-L.size, h.y, e), s: L.size * (1 + 0.06 * lf + (rm ? 0 : 0.16 * pp)), rot: (1 - e) * jit[i].rot, lift: lf + pp * 1.4, a: c01(p * 5), ring: rm ? Math.max(pp, i === hover ? 0.6 : 0) : 0 };
        if (lf > 0.01 || pp > 0.01 || it.ring) top.push(it);
        else drawPrint(g, it.id, it.x, it.y, it.s, it.rot, 0, it.a);
      }
      const ap = c01((T - tGather) / 0.42);
      if (ap > 0) {
        const sc = 0.9 + 0.1 * eBack(ap, 1.6);
        const cx = L.ax + L.aw / 2;
        const cy = L.at + L.ah / 2;
        g.save();
        g.globalAlpha = c01(ap * 3);
        g.translate(cx, cy);
        g.scale(sc, sc);
        g.translate(-cx, -cy);
        g.shadowColor = `rgba(${P.shadow},${P.shadowA})`;
        g.shadowBlur = 18 * d;
        g.shadowOffsetY = 5 * d;
        g.fillStyle = P.surface;
        rr(g, L.ax, L.at, L.aw, L.ah, 12 * L.k);
        g.fill();
        g.shadowColor = "transparent";
        g.shadowBlur = 0;
        g.shadowOffsetY = 0;
        g.strokeStyle = P.line;
        g.lineWidth = 1;
        g.stroke();
        drawIcon(g, "folder", L.ax + L.pad + L.head * 0.36, L.at + L.pad + L.head * 0.36, L.head * 0.72);
        g.fillStyle = P.sunken;
        for (let k = 0; k < 6; k++) {
          const s0 = albumSlot(k, L);
          rr(g, s0.x - L.cell / 2, s0.y - L.cell / 2, L.cell, L.cell, L.cell * 0.08);
          g.fill();
        }
        g.restore();
      }
      members.forEach((i, k) => {
        const h = home(i, L);
        const p2 = c01((T - 0.15 - fallOrder(i) * STAG) / FALL);
        if (p2 <= 0) return;
        const e2 = eBack(p2, 0.9);
        const gp = c01((T - tGather - k * GSTAG) / GDUR);
        const ge = eInOut(gp);
        const as = albumSlot(k, L);
        const pre = k === 0 ? eBack(c01((T - tLift) / 0.32), 2.2) * (1 - ge) : 0;
        const bx = h.x + (1 - e2) * jit[i].dx;
        const by = lerp(-L.size, h.y, e2);
        const u = 1 - ge;
        const mx = (bx + as.x) / 2;
        const my = Math.min(by, as.y) - 46 * L.k;
        drawPrint(g, i, u * u * bx + 2 * u * ge * mx + ge * ge * as.x, u * u * by + 2 * u * ge * my + ge * ge * as.y, lerp(L.size, L.cell, ge) * (1 + 0.06 * pre + 0.2 * Math.sin(Math.PI * gp)), (1 - e2) * jit[i].rot + Math.sin(Math.PI * gp) * (k % 2 ? 0.12 : -0.12), pre + Math.sin(Math.PI * gp), c01(p2 * 5));
      });
      top.sort((a, b) => a.lift - b.lift);
      for (const t of top) {
        drawPrint(g, t.id, t.x, t.y, t.s, t.rot, t.lift, t.a);
        if (t.ring) {
          g.save();
          g.globalAlpha = c01(t.ring);
          g.strokeStyle = P.link;
          g.lineWidth = 2;
          rr(g, t.x - t.s / 2 - 2, t.y - t.s / 2 - 2, t.s + 4, t.s + 4, 4);
          g.stroke();
          g.restore();
        }
      }
      const pp2 = c01((T - tPill) / 0.45);
      if (pp2 > 0) {
        const pw = pillWidth(g, "Link shared", L.fs);
        const pe = eBack(pp2, 2.2);
        drawPill(g, L.ax + L.aw * 0.36 - pw / 2 + (L.ph ? 6 : 0), L.at - 3 + (1 - pe) * 12, "Link shared", "link", L.fs, c01(pp2 * 4), rm ? 1 : 0.6 + 0.4 * pe);
      }
      if (pop && popA.x > 0.01) {
        const h = home(pop.i, L);
        const w2 = pillWidth(g, "Link copied", L.fs);
        const a2 = c01(popA.x);
        drawPill(g, clamp(h.x, w2 / 2 + 8, L.vis - w2 / 2 - 8), h.y - L.size * 0.6 - L.fs * 1.4 - (rm ? 0 : 4 * a2), "Link copied", "link", L.fs, a2 * 1.4, rm ? 1 : 0.7 + 0.3 * popA.x);
      }
    }

    function hit(pos: Pos) {
      if (!lay || T < tSettle) return -1;
      const L = lay;
      const c = Math.floor((pos.x - L.x0) / L.pitch);
      const r = Math.floor((pos.y - L.y0) / L.pitch);
      if (c < 0 || c >= cols || r < 0 || r >= rows) return -1;
      const i = r * cols + c;
      const h = home(i, L);
      if (memberK.has(i) || Math.abs(pos.x - h.x) > L.size / 2 || Math.abs(pos.y - h.y) > L.size / 2) return -1;
      return i;
    }

    const loop = makeLoop(step, render);
    on(cv, "pointermove", (ev) => {
      const e = ev as PointerEvent;
      if (loop.paused || e.pointerType === "touch") return;
      const i = hit(ptrPos(cv, e));
      cv.style.cursor = i >= 0 ? "pointer" : "";
      if (i !== hover) {
        hover = i;
        loop.wake();
      }
    });
    on(cv, "pointerleave", () => {
      if (hover === -1) return;
      hover = -1;
      loop.wake();
    });
    on(cv, "click", (ev) => {
      if (loop.paused) return;
      const i = hit(ptrPos(cv, ev as MouseEvent));
      if (i < 0) return;
      pop = { i, until: clk + 2 };
      if (!rm) {
        popA.x = 0;
        popA.v = 4;
      }
      loop.wake();
    });

    return {
      loop,
      render,
      setup,
      restart() {
        T = rm ? 999 : 0;
        hover = -1;
        pop = null;
        for (const l of lifts) {
          l.x = 0;
          l.v = 0;
        }
        render();
        loop.wake();
      },
    };
  })();

  type Print = { id: number; cat: number; pi: number; tilt: number; where: "pile" | "fly" | "card" | "drag"; card: number; slot: number; f: Flight | null; launchAt: number; lift: Spring; landT: number };
  type Flight = { t0: number; dur: number; toCard: boolean; sign: number; snap?: boolean; from?: Pose | null };
  type Card = { count: number; next: number; bump: Spring; mag: Spring };
  type Drag = { pr: Print; ox: number; oy: number; x: Spring; y: Spring; w: Spring; sx: number; sy: number; moved: boolean; t: number; rot: number; near: number };

  const organise = (() => {
    const cv = el.cvR;
    const g = cv.getContext("2d")!;
    const rs = rng(4242);
    const prints: Print[] = [];
    const cards: Card[] = [];
    let T = 0;
    let clk = 0;
    let phase: "none" | "popin" | "pile" | "sorting" | "sorted" | "gather" | "rmseq" = "none";
    let hold = 0;
    let phi = 0;
    let gatherEnd = 0;
    let afterGather = 1;
    let sortStart = 0;
    let lastLand = 0;
    let pillText = "";
    let fade = 1;
    let rmT = 0;
    let lay: ReturnType<typeof layout> | null = null;
    const lean = { x: { x: 0, v: 0 }, y: { x: 0, v: 0 } };
    const ptr = { x: 0, y: 0, inside: false, moved: -9, mouse: true };
    let drag: Drag | null = null;
    const pillA: Spring = { x: 0, v: 0 };
    let wantSort = false;
    const POP_STAG = 0.009;
    const POP_DUR = 0.42;
    const FLY = 0.7;
    const SORT_T = 3.7;

    const perm = Array.from({ length: N }, (_, i) => i);
    for (let i = N - 1; i > 0; i--) {
      const j = Math.floor(rs() * (i + 1));
      [perm[i], perm[j]] = [perm[j], perm[i]];
    }
    for (let i = 0; i < N; i++) prints.push({ id: i, cat: specs[i].cat, pi: perm[i], tilt: (rs() * 2 - 1) * 0.262, where: "pile", card: -1, slot: -1, f: null, launchAt: -1, lift: { x: 0, v: 0 }, landT: -9 });
    for (let i = 0; i < 4; i++) cards.push({ count: 0, next: 0, bump: { x: 0, v: 0 }, mag: { x: 0, v: 0 } });

    function layout() {
      const vis = M.visR;
      const H = M.panelH;
      const ph = M.mode === "phone";
      const spots: Pos[] = [];
      if (ph) {
        const cw = (vis - 20 - 18) / 4;
        const ch = 108;
        const cy = H - 136 - 8 - ch;
        for (let i = 0; i < 4; i++) spots.push({ x: 10 + i * (cw + 6), y: cy });
        const pr = clamp((cy - 18) / 2, 30, 84);
        const pad = 6;
        const pitch = (cw - 2 * pad) / 6;
        return { ph, vis, s: 1, cw, ch, pad, head: 30, rad: 10, cards: spots, pile: { x: vis / 2, y: 10 + (cy - 18) / 2, r: pr }, fsName: 11, fsBadge: 11, fsPill: 11, icon: 12, gridTop: pad + 32, psize: pr * 0.3, magR: 46, stick: 4, pitch, mini: pitch - 2.2, rmax: pr - pr * 0.3 * 0.55 };
      }
      const top = 64;
      const bot = H - 190 - 14;
      const s = clamp(Math.min((vis - 64) / 512, (bot - top) / 300), 0.6, 1.4);
      const x0 = (vis - 512 * s) / 2;
      const y0 = top + (bot - top - 296 * s) / 2;
      for (let i = 0; i < 4; i++) spots.push({ x: x0 + (236 + (i % 2) * 143) * s, y: y0 + Math.floor(i / 2) * 153 * s });
      const cw = 133 * s;
      const pad = 10 * s;
      const head = 22 * s;
      const pileR = 108 * s;
      const psize = pileR * 0.27;
      const pitch = (cw - 2 * pad) / 6;
      return { ph, vis, s, cw, ch: 143 * s, pad, head, rad: 12 * s, cards: spots, pile: { x: x0 + 108 * s, y: y0 + 148 * s, r: pileR }, fsName: Math.max(11, 12 * s), fsBadge: Math.max(11, 11 * s), fsPill: Math.max(11, 11 * s), icon: 15 * s, gridTop: pad + head + 6 * s, psize, magR: 70 * s, stick: 6 * s, pitch, mini: pitch - Math.max(1.5, 2.2 * s), rmax: pileR - psize * 0.55 };
    }
    type Lay = ReturnType<typeof layout>;

    function pilePos(pr: Print, L: Lay): Pose {
      const rad = L.rmax * Math.sqrt((pr.pi + 0.5) / N);
      const th = pr.pi * 2.39996323 + phi;
      const lf = 0.35 + (0.65 * rad) / L.rmax;
      return { x: L.pile.x + Math.cos(th) * rad + lean.x.x * lf, y: L.pile.y + Math.sin(th) * rad + lean.y.x * lf, rot: wrapPi(pr.tilt + phi), size: L.psize };
    }
    function slotPos(ci: number, slot: number, L: Lay): Pose {
      const cd = L.cards[ci];
      const c = slot % 6;
      const r = Math.min(4, Math.floor(slot / 6));
      return { x: cd.x + L.pad + (c + 0.5) * L.pitch, y: cd.y + L.gridTop + (r + 0.5) * L.pitch, rot: 0, size: L.mini };
    }
    function flyPose(pr: Print, L: Lay) {
      const f = pr.f!;
      const p = c01((T - f.t0) / f.dur);
      const A = f.toCard ? f.from || pilePos(pr, L) : f.from || slotPos(pr.card, pr.slot, L);
      const B = f.toCard ? slotPos(pr.card, pr.slot, L) : pilePos(pr, L);
      const e = f.snap ? eBack(p, 1.5) : eInOut(p);
      const dx = B.x - A.x;
      const dy = B.y - A.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const bow = f.snap ? 0 : d * 0.3 * f.sign;
      const cx = (A.x + B.x) / 2 - (dy / d) * bow;
      const cy = (A.y + B.y) / 2 + (dx / d) * bow - (f.snap ? 0 : d * 0.1);
      const u = 1 - e;
      const sw = Math.sin(Math.PI * p);
      return {
        x: u * u * A.x + 2 * u * e * cx + e * e * B.x,
        y: u * u * A.y + 2 * u * e * cy + e * e * B.y,
        rot: f.toCard ? lerp(A.rot, 0, eOut(c01(p / 0.6))) : lerp(A.rot, B.rot, eInOut(p)),
        size: lerp(A.size, B.size, c01(e)) * (1 + (f.snap ? 0.06 : 0.24) * sw),
        lift: sw,
      };
    }
    function resetCards() {
      for (const c of cards) {
        c.count = 0;
        c.next = 0;
        c.bump.x = 0;
        c.bump.v = 0;
      }
    }
    function toPileAll() {
      for (const p of prints) {
        p.where = "pile";
        p.card = -1;
        p.slot = -1;
        p.f = null;
        p.launchAt = -1;
        p.lift.x = 0;
        p.lift.v = 0;
        p.landT = -9;
      }
      resetCards();
    }
    function toCardsAll() {
      toPileAll();
      for (const p of prints) {
        const c = cards[p.cat];
        p.where = "card";
        p.card = p.cat;
        p.slot = c.next++;
        c.count++;
      }
    }
    function start() {
      drag = null;
      wantSort = false;
      lean.x.x = lean.y.x = 0;
      pillA.x = 0;
      pillA.v = 0;
      fade = 1;
      T = 0;
      if (rm) {
        toCardsAll();
        phase = "sorted";
        pillText = SORTED_NOTE;
        pillA.x = 1;
      } else {
        toPileAll();
        phi = 0;
        phase = "popin";
      }
    }
    function launch(pr: Print, t0: number, ci: number, extra?: Partial<Flight>) {
      const c = cards[ci];
      pr.where = "fly";
      pr.card = ci;
      pr.slot = Math.min(c.next++, 29);
      pr.launchAt = -1;
      const sign = lay && lay.ph ? (rs() < 0.5 ? -1 : 1) * (0.4 + rs() * 0.6) : rs() < 0.82 ? -(0.45 + rs() * 0.7) : 0.35;
      pr.f = { t0, dur: FLY, toCard: true, sign, ...extra };
    }
    function beginSort() {
      const list = prints.filter((p) => p.where === "pile");
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(rs() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
      const m = list.length;
      const total = m > 1 ? SORT_T * Math.pow(m / N, 0.75) : 0;
      sortStart = T;
      phase = "sorting";
      wantSort = false;
      // Launches start slowly and speed up, like a pile being dealt out.
      list.forEach((p, i) => (p.launchAt = T + (m > 1 ? total * Math.pow(i / (m - 1), 0.55) : 0)));
      pillText = m ? "" : "Sorted by hand · sample photos";
    }
    function gather(holdAfter: number) {
      phase = "gather";
      afterGather = holdAfter;
      gatherEnd = T;
      wantSort = false;
      const L = lay ?? layout();
      for (const pr of prints) {
        pr.launchAt = -1;
        if (pr.where !== "card" && pr.where !== "fly") continue;
        const from = pr.where === "fly" ? flyPose(pr, L) : null;
        const t0 = T + (from ? 0 : rs() * 0.3);
        if (pr.where === "card") cards[pr.card].count--;
        pr.where = "fly";
        pr.f = { t0, dur: 0.58, toCard: false, sign: (rs() < 0.5 ? -1 : 1) * (0.3 + rs() * 0.5), from: from ? { x: from.x, y: from.y, rot: from.rot, size: from.size } : null };
        gatherEnd = Math.max(gatherEnd, t0 + 0.58);
      }
      for (const c of cards) c.next = 0;
    }
    function rmCycle() {
      phase = "rmseq";
      rmT = 0;
    }
    function sortNow() {
      if (rm) return rmCycle();
      if (phase === "pile") hold = 0;
      else if (phase === "popin") wantSort = true;
      else if (phase === "gather") afterGather = 0.25;
      else gather(0.25);
    }
    function replay() {
      if (rm) return rmCycle();
      if (phase === "popin") return;
      if (phase === "pile") hold = 1;
      else gather(1);
    }
    function nearestCard(px: number, py: number, L: Lay) {
      let best = -1;
      let bd = 1e9;
      L.cards.forEach((cd, i) => {
        const dx = Math.max(cd.x - px, 0, px - cd.x - L.cw);
        const dy = Math.max(cd.y - py, 0, py - cd.y - L.ch);
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < bd) {
          bd = d;
          best = i;
        }
      });
      return bd < L.magR ? { i: best, w: Math.pow(1 - bd / L.magR, 1.2) } : null;
    }

    function step(dt: number) {
      clk += dt;
      const L = lay ?? layout();
      let busy = false;
      let anyPile = false;
      let anyFly = false;
      if (phase === "rmseq") {
        const before = rmT;
        rmT += dt;
        if (before < 0.15 && rmT >= 0.15) {
          toPileAll();
          pillA.x = 0;
        }
        if (before < 1.05 && rmT >= 1.05) {
          toCardsAll();
          pillText = SORTED_NOTE;
        }
        fade = rmT < 0.15 ? 1 - rmT / 0.15 : rmT < 0.3 ? (rmT - 0.15) / 0.15 : rmT < 0.9 ? 1 : rmT < 1.05 ? 1 - (rmT - 0.9) / 0.15 : c01((rmT - 1.05) / 0.15);
        if (rmT >= 1.2) {
          fade = 1;
          phase = "sorted";
          pillA.x = 1;
        }
        return true;
      }
      T += dt;
      if (phase === "popin" && T > N * POP_STAG + POP_DUR) {
        phase = "pile";
        hold = wantSort ? 0.15 : 1;
      }
      if (phase === "gather" && T >= gatherEnd) {
        phase = "pile";
        hold = afterGather;
      }
      if (phase === "pile") {
        const dz = ptr.x - L.pile.x;
        const dw = ptr.y - L.pile.y;
        // The sort waits while someone is playing with the pile.
        const over = ptr.inside && dz * dz + dw * dw < L.pile.r * L.pile.r * 1.3 && clk - ptr.moved < 1.2;
        if (!drag && !over) hold -= dt;
        if (hold <= 0 && !drag) beginSort();
      }
      for (const pr of prints) {
        if (pr.where === "pile") {
          anyPile = true;
          if (pr.launchAt >= 0 && T >= pr.launchAt) {
            launch(pr, pr.launchAt, pr.cat);
            anyFly = true;
            continue;
          }
          let tg = 0;
          if (ptr.inside && ptr.mouse && !drag && !rm && phase !== "popin") {
            const pp = pilePos(pr, L);
            const q1 = c01(1 - Math.hypot(ptr.x - pp.x, ptr.y - pp.y) / (L.psize * 1.6));
            tg = q1 * q1 * (3 - 2 * q1);
          }
          if ((pr.lift.x !== tg || pr.lift.v !== 0) && spring(pr.lift, tg, 260, 24, dt)) busy = true;
        } else if (pr.where === "fly") {
          anyFly = true;
          const f = pr.f!;
          if (T < f.t0 + f.dur) continue;
          if (f.toCard) {
            pr.where = "card";
            pr.landT = T;
            lastLand = f.t0 + f.dur;
            cards[pr.card].count++;
            cards[pr.card].bump.v += 7;
            pr.f = null;
          } else {
            pr.where = "pile";
            pr.card = -1;
            pr.slot = -1;
            pr.lift.x = 0;
            pr.lift.v = 0;
            pr.f = null;
            if (phase === "sorting") pr.launchAt = T;
            else if (phase === "sorted") launch(pr, T, pr.cat);
          }
        } else if (pr.where === "card" && T - pr.landT < 0.25) busy = true;
      }
      if (phase === "sorting" && !anyFly && !prints.some((p) => p.where === "pile" && p.launchAt >= 0)) {
        phase = "sorted";
        if (!pillText) pillText = `Sorted in ${(Math.max(lastLand, sortStart) - sortStart).toFixed(1)} s · sample photos`;
      }
      if (anyPile && !rm) phi += dt * 0.05;
      let lx = 0;
      let ly = 0;
      if (ptr.inside && ptr.mouse && anyPile && !rm) {
        const vx = ptr.x - L.pile.x;
        const vy = ptr.y - L.pile.y;
        const vl = Math.hypot(vx, vy) || 1;
        const mm = c01(vl / (L.pile.r * 2.5)) * 10 * L.s;
        lx = (vx / vl) * mm;
        ly = (vy / vl) * mm;
      }
      if (spring(lean.x, lx, 50, 12, dt)) busy = true;
      if (spring(lean.y, ly, 50, 12, dt)) busy = true;
      let near: { i: number; w: number } | null = null;
      if (drag) {
        busy = true;
        near = nearestCard(ptr.x, ptr.y, L);
        let tx = ptr.x - drag.ox;
        let ty = ptr.y - drag.oy;
        let w = 0;
        if (near) {
          w = near.w * 0.8;
          const sp = slotPos(near.i, Math.min(cards[near.i].next, 29), L);
          tx = lerp(tx, sp.x, w);
          ty = lerp(ty, sp.y, w);
        }
        spring(drag.x, tx, 700, 44, dt);
        spring(drag.y, ty, 700, 44, dt);
        spring(drag.w, w, 200, 26, dt);
        drag.near = near ? near.i : -1;
      }
      cards.forEach((c, i) => {
        if (spring(c.bump, 0, 380, 17, dt)) busy = true;
        if (spring(c.mag, near && near.i === i ? near.w : 0, 220, 26, dt)) busy = true;
      });
      if (spring(pillA, phase === "sorted" ? 1 : 0, 170, 20, dt)) busy = true;
      return busy || phase === "popin" || phase === "sorting" || phase === "gather" || phase === "pile" || anyFly;
    }

    function fitText(text: string, x: number, y: number, maxW: number) {
      const w = g.measureText(text).width;
      if (w <= maxW) return g.fillText(text, x, y);
      g.save();
      g.translate(x, y);
      g.scale(Math.max(0.86, maxW / w), 1);
      g.fillText(text, 0, 0);
      g.restore();
    }

    function render() {
      const L = (lay = layout());
      const d = M.dpr;
      g.setTransform(d, 0, 0, d, 0, 0);
      g.clearRect(0, 0, M.panelW, M.panelH);
      g.save();
      g.strokeStyle = P.lineStrong;
      g.lineWidth = 1.6;
      g.lineCap = "round";
      g.setLineDash([0.5, 7]);
      g.beginPath();
      g.arc(L.pile.x, L.pile.y, L.pile.r * 0.9, 0, Math.PI * 2);
      g.stroke();
      g.restore();
      L.cards.forEach((cd, i) => {
        const mg = c01(cards[i].mag.x);
        g.save();
        g.shadowColor = `rgba(${P.shadow},${P.shadowA * (0.75 + 0.6 * mg)})`;
        g.shadowBlur = (14 + 12 * mg) * d;
        g.shadowOffsetY = (4 + 3 * mg) * d;
        g.fillStyle = P.surface;
        rr(g, cd.x, cd.y, L.cw, L.ch, L.rad);
        g.fill();
        g.shadowColor = "transparent";
        g.shadowBlur = 0;
        g.shadowOffsetY = 0;
        g.strokeStyle = P.line;
        g.lineWidth = 1;
        g.stroke();
        if (mg > 0.01) {
          g.globalAlpha = mg;
          g.strokeStyle = P.link;
          g.lineWidth = 2;
          g.stroke();
          g.globalAlpha = 1;
        }
        g.fillStyle = P.ink;
        g.textBaseline = "middle";
        g.textAlign = "left";
        g.font = `600 ${L.fsName}px ${FONT}`;
        if (L.ph) {
          drawIcon(g, "folder", cd.x + L.pad + L.icon / 2, cd.y + L.pad + L.icon / 2 + 1, L.icon);
          fitText(FOLDERS[i], cd.x + L.pad, cd.y + L.pad + 22.5, L.cw - 2 * L.pad);
        } else {
          const hy = cd.y + L.pad + L.head / 2 - 1.5 * L.s;
          drawIcon(g, "folder", cd.x + L.pad + L.icon / 2, hy, L.icon);
          fitText(FOLDERS[i], cd.x + L.pad + L.icon + 6 * L.s, hy + L.fsName * 0.06, L.cw - 2 * L.pad - L.icon - 6 * L.s);
        }
        g.restore();
      });
      for (const pr of prints) {
        if (pr.where !== "card") continue;
        const po = slotPos(pr.card, pr.slot, L);
        const q2 = c01((T - pr.landT) / 0.22);
        drawPrint(g, pr.id, po.x, po.y, po.size * (1 + 0.14 * (1 - q2) * (1 - q2)), 0, 0, fade);
      }
      cards.forEach((c, i) => {
        if (c.count <= 0) return;
        const cd = L.cards[i];
        g.save();
        g.font = `600 ${L.fsBadge}px ${FONT}`;
        const tx = String(c.count);
        const bh = Math.round(L.fsBadge * 1.75);
        const bw = Math.max(bh, g.measureText(tx).width + L.fsBadge * 1.05);
        const sc = 1 + clamp(c.bump.x, -0.2, 0.5);
        g.translate(cd.x + L.cw - bw / 2 + L.stick, cd.y + 1);
        g.scale(sc, sc);
        g.globalAlpha = fade;
        g.fillStyle = P.ink;
        rr(g, -bw / 2, -bh / 2, bw, bh, bh / 2);
        g.fill();
        g.fillStyle = P.onInk;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(tx, 0, L.fsBadge * 0.07);
        g.restore();
      });
      if (pillA.x > 0.01 && pillText) drawPill(g, L.pile.x, L.pile.y, pillText, "tick", L.fsPill, pillA.x, rm ? 1 : 0.9 + 0.1 * pillA.x);
      const pile = prints.filter((p) => p.where === "pile");
      const fly = prints.filter((p) => p.where === "fly");
      pile.sort((a, b) => {
        const la = a.lift.x > 0.03 ? 1 : 0;
        const lb = b.lift.x > 0.03 ? 1 : 0;
        return la - lb || (la ? a.lift.x - b.lift.x : a.pi - b.pi);
      });
      for (const pr of pile) {
        const po = pilePos(pr, L);
        const ps = phase === "popin" ? eBack(c01((T - pr.pi * POP_STAG) / POP_DUR), 2.4) : 1;
        if (ps <= 0) continue;
        drawPrint(g, pr.id, po.x, po.y, po.size * ps * (1 + 0.24 * pr.lift.x), po.rot, pr.lift.x, fade * c01(ps * 3));
      }
      for (const pr of fly) {
        const f = pr.f!;
        if (T < f.t0) {
          const po = f.from || slotPos(pr.card, pr.slot, L);
          drawPrint(g, pr.id, po.x, po.y, po.size, po.rot || 0, 0, 1);
          continue;
        }
        const po = flyPose(pr, L);
        drawPrint(g, pr.id, po.x, po.y, po.size, po.rot, po.lift, 1);
      }
      if (drag) {
        const age = clk - drag.t;
        const grow = eOut(c01(age / 0.18));
        drawPrint(g, drag.pr.id, drag.x.x, drag.y.x, lerp(L.psize * (1 + 0.3 * grow), L.mini * 1.5, c01(drag.w.x)), drag.rot * Math.exp(-9 * age), 1, 1);
      }
    }

    function hitPile(pos: Pos) {
      if (!lay || phase === "popin" || phase === "rmseq") return null;
      let best: { pr: Print; po: Pose } | null = null;
      let bo = -1;
      for (const pr of prints) {
        if (pr.where !== "pile") continue;
        const po = pilePos(pr, lay);
        const dx = pos.x - po.x;
        const dy = pos.y - po.y;
        const c = Math.cos(-po.rot);
        const s = Math.sin(-po.rot);
        const lx = dx * c - dy * s;
        const ly = dx * s + dy * c;
        const h = (po.size * (1 + 0.24 * pr.lift.x)) / 2 + 2;
        if (Math.abs(lx) > h || Math.abs(ly) > h) continue;
        const o = (pr.lift.x > 0.03 ? 1000 + pr.lift.x * 100 : 0) + pr.pi;
        if (o > bo) {
          bo = o;
          best = { pr, po };
        }
      }
      return best;
    }

    const loop = makeLoop(step, render);
    function endDrag(e: PointerEvent, cancel: boolean) {
      if (!drag || !lay) return;
      const dg = drag;
      const pr = dg.pr;
      const L = lay;
      drag = null;
      if (cv.hasPointerCapture(e.pointerId)) cv.releasePointerCapture(e.pointerId);
      cv.style.cursor = "";
      const from = { x: dg.x.x, y: dg.y.x, rot: dg.rot * Math.exp(-9 * (clk - dg.t)), size: lerp(L.psize * 1.3, L.mini * 1.5, c01(dg.w.x)) };
      const tap = !cancel && !dg.moved && clk - dg.t < 0.45;
      const near = cancel || tap ? null : nearestCard(ptr.x, ptr.y, L);
      if (near) {
        launch(pr, T, near.i, { dur: rm ? 0.01 : 0.36, snap: true, from });
        if (phase === "pile") hold = Math.max(hold, 1.4);
      } else if (!cancel && (phase === "sorting" || phase === "sorted")) launch(pr, T, pr.cat, { dur: 0.5, from });
      else if (tap) {
        pr.where = "pile";
        if (phase === "pile") sortNow();
      } else {
        pr.where = "fly";
        pr.f = { t0: T, dur: rm ? 0.01 : 0.42, toCard: false, snap: true, sign: 0, from };
      }
      loop.wake();
    }
    on(cv, "pointerdown", (ev) => {
      const e = ev as PointerEvent;
      if (e.button || loop.paused) return;
      const pos = ptrPos(cv, e);
      Object.assign(ptr, { x: pos.x, y: pos.y, inside: true, moved: clk, mouse: e.pointerType !== "touch" });
      const h = hitPile(pos);
      if (h) {
        drag = { pr: h.pr, ox: pos.x - h.po.x, oy: pos.y - h.po.y, x: { x: h.po.x, v: 0 }, y: { x: h.po.y, v: 0 }, w: { x: 0, v: 0 }, sx: pos.x, sy: pos.y, moved: false, t: clk, rot: h.po.rot, near: -1 };
        h.pr.where = "drag";
        h.pr.launchAt = -1;
        h.pr.lift.x = 0;
        h.pr.lift.v = 0;
        cv.setPointerCapture(e.pointerId);
        cv.style.cursor = "grabbing";
        e.preventDefault();
      }
      loop.wake();
    });
    on(cv, "pointermove", (ev) => {
      const e = ev as PointerEvent;
      const pos = ptrPos(cv, e);
      ptr.x = pos.x;
      ptr.y = pos.y;
      ptr.mouse = e.pointerType !== "touch";
      ptr.inside = ptr.mouse || !!drag;
      ptr.moved = clk;
      if (drag) {
        if (Math.abs(pos.x - drag.sx) + Math.abs(pos.y - drag.sy) > 6) drag.moved = true;
      } else if (!loop.paused && ptr.mouse) cv.style.cursor = hitPile(pos) ? "grab" : "";
      loop.wake();
    });
    on(cv, "pointerup", (ev) => {
      const e = ev as PointerEvent;
      endDrag(e, false);
      if (e.pointerType === "touch") ptr.inside = false;
    });
    on(cv, "pointercancel", (ev) => {
      endDrag(ev as PointerEvent, true);
      ptr.inside = false;
    });
    on(cv, "pointerleave", () => {
      if (drag) return;
      ptr.inside = false;
      loop.wake();
    });

    return {
      loop,
      render,
      restart() {
        start();
        render();
        loop.wake();
      },
      sortNow() {
        if (loop.paused) setPaused("r", false);
        sortNow();
        loop.wake();
      },
      replay() {
        if (loop.paused) setPaused("r", false);
        replay();
        loop.wake();
      },
    };
  })();

  function renderAll() {
    drive.render();
    if (!solo) organise.render();
  }

  function setPaused(which: "l" | "r", v: boolean) {
    const sc: Scene = which === "l" ? drive : organise;
    const btn = which === "l" ? el.pauseL : el.pauseR;
    sc.loop.paused = v;
    btn.dataset.paused = v ? "true" : "false";
    btn.setAttribute("aria-label", `${v ? "Play" : "Pause"} ${which === "l" ? "drive animation" : "Smart Organise animation"}`);
    if (v) sc.loop.stop();
    else sc.loop.wake();
  }

  function sizeCanvases() {
    M.dpr = Math.min(2, win.devicePixelRatio || 1);
    M.panelW = el.cvL.clientWidth || M.W;
    M.panelH = el.cvL.clientHeight || M.H;
    for (const c of solo ? [el.cvL] : [el.cvL, el.cvR]) {
      const w = Math.max(1, Math.round(M.panelW * M.dpr));
      const h = Math.max(1, Math.round(M.panelH * M.dpr));
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
    }
  }

  function resize() {
    if (dead) return;
    const W = stage.clientWidth;
    const H = stage.clientHeight;
    if (!W || !H) return;
    const mode = W < PHONE_BELOW ? "phone" : "desktop";
    const changed = mode !== M.mode;
    if (changed) {
      M.mode = mode;
      stage.dataset.mode = mode;
    }
    M.W = W;
    M.H = H;
    sizeCanvases();
    if (changed) {
      if (mode === "phone") {
        split.x = 0.5;
        split.v = 0;
      }
      active = "?";
      setActive();
      drive.setup();
    }
    applySplit();
    renderAll();
  }

  M.W = stage.clientWidth;
  M.H = stage.clientHeight;
  M.mode = M.W && M.W < PHONE_BELOW ? "phone" : "desktop";
  stage.dataset.mode = M.mode;
  stage.dataset.rm = rm ? "true" : "false";
  sizeCanvases();
  applySplit();
  drive.setup();
  setActive();

  const ro = new ResizeObserver(resize);
  ro.observe(stage);
  const io = new IntersectionObserver(
    (entries) => {
      for (const en of entries) {
        const sc: Scene = en.target === el.halfL ? drive : organise;
        sc.loop.visible = en.isIntersecting;
        if (en.isIntersecting) sc.loop.wake();
      }
    },
    { threshold: 0.01 },
  );
  io.observe(el.halfL);
  if (solo) organise.loop.visible = false;
  else io.observe(el.halfR);
  on(doc, "visibilitychange", () => {
    tabHidden = doc.hidden;
    if (tabHidden) return;
    drive.loop.wake();
    organise.loop.wake();
  });
  on(el.halfL, "pointerenter", (e) => {
    if ((e as PointerEvent).pointerType === "touch") return;
    hoverHalf = "l";
    setActive();
  });
  on(el.halfR, "pointerenter", (e) => {
    if ((e as PointerEvent).pointerType === "touch") return;
    hoverHalf = "r";
    setActive();
  });
  on(stage, "pointerleave", () => {
    hoverHalf = "";
    setActive();
  });
  on(stage, "focusin", (e) => {
    const t = e.target as Element;
    kbHalf = t.matches(":focus-visible") ? (el.halfL.contains(t) ? "l" : el.halfR.contains(t) ? "r" : "") : "";
    setActive();
  });
  on(stage, "focusout", (e) => {
    const next = (e as FocusEvent).relatedTarget as Node | null;
    if (next && stage.contains(next)) return;
    kbHalf = "";
    setActive();
  });
  on(el.pauseL, "click", () => setPaused("l", !drive.loop.paused));
  on(el.pauseR, "click", () => setPaused("r", !organise.loop.paused));
  on(el.sort, "click", () => organise.sortNow());
  on(el.replay, "click", () => organise.replay());
  on(stage, "keydown", (ev) => {
    const e = ev as KeyboardEvent;
    if (e.code !== "Space" || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (solo || (e.target as Element).closest("button,a,input,select,textarea,[contenteditable='true']")) return;
    e.preventDefault();
    organise.sortNow();
  });
  on(mqRM, "change", () => {
    if (mqRM.matches === rm) return;
    rm = mqRM.matches;
    stage.dataset.rm = rm ? "true" : "false";
    if (rm) {
      split.x = splitTarget;
      split.v = 0;
      applySplit();
    }
    setPaused("l", false);
    setPaused("r", false);
    drive.restart();
    if (!solo) organise.restart();
  });
  void doc.fonts.ready.then(() => {
    if (!dead) renderAll();
  });
  drive.restart();
  if (!solo) organise.restart();

  return {
    setTheme(t) {
      P = PALETTES[t];
      buildShadow();
      renderAll();
    },
    destroy() {
      dead = true;
      drive.loop.stop();
      organise.loop.stop();
      if (splitRaf) cancelAnimationFrame(splitRaf);
      ro.disconnect();
      io.disconnect();
      for (const off of offs) off();
    },
  };
}
