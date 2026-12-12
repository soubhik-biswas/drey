"use client";

import { createSortScene, SORT_SECONDS, type Rect, type SceneTile } from "./sort-scene";

export type ReelCard = { label: string; count: number };
export type ReelInput = {
  title: string;
  tiles: SceneTile[];
  cards: ReelCard[];
  cardOf: (id: string) => number | null;
  stats: string[];
  dark: boolean;
};

const W = 1080;
const H = 1920;
const INTRO = 1.4;
const OUTRO = 2.6;

const TYPES = ["video/mp4;codecs=avc1.42E01E", "video/mp4", "video/webm;codecs=vp9", "video/webm"];

export function reelType(): string | null {
  if (typeof MediaRecorder === "undefined" || typeof HTMLCanvasElement.prototype.captureStream !== "function") return null;
  return TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? null;
}

function roundRect(g: CanvasRenderingContext2D, r: Rect, radius: number) {
  g.beginPath();
  g.roundRect(r.x, r.y, r.w, r.h, radius);
}

export async function recordReel(input: ReelInput, onProgress?: (fraction: number) => void): Promise<{ blob: Blob; ext: string }> {
  const type = reelType();
  if (!type) throw new Error("This browser can't record video.");
  const ink = input.dark ? "#F1EEE7" : "#141B2B";
  const muted = input.dark ? "#A3A9B5" : "#545A66";
  const paper = input.dark ? "#0F131A" : "#F7F5F0";
  const surface = input.dark ? "#171C25" : "#FFFEFB";
  const line = input.dark ? "#2A3241" : "#E2DED5";
  const action = input.dark ? "#99C0F8" : "#193F74";

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const cols = 2;
  const shown = input.cards.slice(0, 6);
  const cardRect = (i: number): Rect | null => {
    if (i >= shown.length) return null;
    const cw = (W - 120 - 40) / cols;
    const ch = 270;
    return { x: 60 + (i % cols) * (cw + 40), y: 900 + Math.floor(i / cols) * (ch + 36), w: cw, h: ch };
  };
  const drop = (i: number): Rect | null => {
    const r = cardRect(i);
    return r ? { x: r.x + 24, y: r.y + 92, w: r.w - 48, h: r.h - 112 } : null;
  };
  const landed = new Map<number, number>();
  let start = 0;
  let sortAt = 0;
  let doneAt = Infinity;

  const scene = createSortScene(canvas, {
    pile: () => ({ x: 140, y: 270, w: W - 280, h: 590 }),
    card: drop,
    cell: 76,
    background: paper,
    onLand: (c, n, of) => landed.set(c, Math.round((n / of) * shown[c].count)),
    onDone: () => (doneAt = performance.now()),
    decorate: (g, time) => {
      const t = (time - start) / 1000;
      g.fillStyle = muted;
      g.font = "500 40px Inter, ui-sans-serif, system-ui, sans-serif";
      g.textAlign = "left";
      g.fillText("Smart Organise", 60, 120);
      g.fillStyle = ink;
      g.font = "700 72px Inter, ui-sans-serif, system-ui, sans-serif";
      g.fillText(input.title, 60, 210, W - 120);
      shown.forEach((card, i) => {
        const r = cardRect(i)!;
        g.fillStyle = surface;
        g.strokeStyle = line;
        g.lineWidth = 2;
        roundRect(g, r, 28);
        g.fill();
        g.stroke();
        g.fillStyle = ink;
        g.font = "600 34px Inter, ui-sans-serif, system-ui, sans-serif";
        g.fillText(card.label, r.x + 24, r.y + 56, r.w - 150);
        g.fillStyle = action;
        g.textAlign = "right";
        g.fillText((landed.get(i) ?? 0).toLocaleString("en-GB"), r.x + r.w - 24, r.y + 56);
        g.textAlign = "left";
      });
      const outro = doneAt === Infinity ? 0 : Math.min(1, (performance.now() - doneAt) / 500);
      if (outro > 0) {
        g.globalAlpha = outro;
        g.fillStyle = paper;
        g.fillRect(0, 1800, W, 120);
        g.fillStyle = ink;
        g.font = "600 44px Inter, ui-sans-serif, system-ui, sans-serif";
        g.textAlign = "center";
        g.fillText(input.stats.join("  ·  "), W / 2, 1850, W - 120);
        g.fillStyle = muted;
        g.font = "500 34px Inter, ui-sans-serif, system-ui, sans-serif";
        g.fillText("Sorted on this device with Drey", W / 2, 1900);
        g.textAlign = "left";
      }
      onProgress?.(Math.min(1, t / (INTRO + SORT_SECONDS + OUTRO)));
    },
  });

  const stream = canvas.captureStream(30);
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise<void>((resolve) => (rec.onstop = () => resolve()));
  start = performance.now();
  scene.load(input.tiles.slice(0, 500), INTRO * 700);
  rec.start(250);
  await new Promise((r) => setTimeout(r, INTRO * 1000));
  sortAt = performance.now();
  scene.sort(input.cardOf);
  await new Promise<void>((resolve) => {
    const tick = () => {
      if (performance.now() - Math.min(doneAt, sortAt + (SORT_SECONDS + 1) * 1000) > OUTRO * 1000) resolve();
      else setTimeout(tick, 100);
    };
    tick();
  });
  rec.stop();
  await stopped;
  scene.destroy();
  stream.getTracks().forEach((t) => t.stop());
  return { blob: new Blob(chunks, { type: type.split(";")[0] }), ext: type.startsWith("video/mp4") ? "mp4" : "webm" };
}
