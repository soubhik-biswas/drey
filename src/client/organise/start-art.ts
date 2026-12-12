"use client";

import { paintScene, rr, rng, type Scene } from "@/client/welcome/art";
import { createAtlas, printPen, type PrintPen } from "./scene";
import { paletteFor, type Theme } from "./stage";

type G = CanvasRenderingContext2D;

const SCENES: Scene[] = ["sunset", "sea", "night", "hills", "dusk", "shot", "doc", "video"];
const EACH = 3;
const PHOTOS = 6 * EACH;
const GOLDEN_ANGLE = 2.39996323;

export const RECIPE_SCENES: Record<string, [Scene, Scene, Scene]> = {
  downloads: ["doc", "shot", "video"],
  photos: ["shot", "sunset", "night"],
  colour: ["sunset", "sea", "hills"],
  months: ["sea", "night", "dusk"],
  photographer: ["sunset", "night", "video"],
  student: ["doc", "shot", "hills"],
  creator: ["video", "shot", "sunset"],
  freelancer: ["doc", "shot", "sea"],
};

let atlas: HTMLCanvasElement | null = null;
const pens: Partial<Record<Theme, PrintPen>> = {};

function penFor(doc: Document, theme: Theme): PrintPen {
  if (!atlas) {
    const a = createAtlas(doc, SCENES.length * EACH);
    SCENES.forEach((scene, s) => {
      for (let k = 0; k < EACH; k++) a.paint(s * EACH + k, (g, size) => paintScene(g, scene, size, 1000 + (s * EACH + k) * 7919));
    });
    atlas = a.canvas;
  }
  return (pens[theme] ??= printPen(doc, () => atlas!, () => paletteFor(theme)).draw);
}

const idOf = (scene: Scene, nth = 0) => SCENES.indexOf(scene) * EACH + nth;

function begin(cv: HTMLCanvasElement): { g: G; w: number; h: number } | null {
  const w = cv.clientWidth;
  const h = cv.clientHeight;
  if (!w || !h) return null;
  const d = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(w * d);
  cv.height = Math.round(h * d);
  const g = cv.getContext("2d")!;
  g.setTransform(d, 0, 0, d, 0, 0);
  g.clearRect(0, 0, w, h);
  return { g, w, h };
}

export type Painter = (cv: HTMLCanvasElement, theme: Theme) => void;

export const paintFolderArt: Painter = (cv, theme) => {
  const a = begin(cv);
  if (!a) return;
  const { g, w, h } = a;
  const pen = penFor(cv.ownerDocument, theme);
  const P = paletteFor(theme);
  const z = Math.min(h * 0.62, w * 0.5);
  const x = w / 2 - z / 2;
  const y = h / 2 - z * 0.36;
  g.fillStyle = P.brass;
  rr(g, x, y - z * 0.08, z * 0.46, z * 0.3, z * 0.07);
  g.fill();
  [idOf("sunset"), idOf("sea"), idOf("night")].forEach((id, i) => pen(g, id, w / 2 + (i - 1) * z * 0.24, y + z * 0.12 - (i === 1 ? z * 0.06 : 0), z * 0.36, (i - 1) * 0.16, 0.4, 1));
  g.fillStyle = P.brass;
  rr(g, x, y + z * 0.16, z, z * 0.58, z * 0.08);
  g.fill();
  g.fillStyle = "rgba(255,255,255,0.22)";
  rr(g, x + z * 0.08, y + z * 0.26, z * 0.3, z * 0.06, z * 0.03);
  g.fill();
};

export const paintPileArt: Painter = (cv, theme) => {
  const a = begin(cv);
  if (!a) return;
  const { g, w, h } = a;
  const pen = penFor(cv.ownerDocument, theme);
  const r = Math.min(w, h) * 0.42;
  const size = r * 0.3;
  const tilt = rng(7);
  for (let i = 0; i < 60; i++) {
    const rad = (r - size * 0.5) * Math.sqrt((i + 0.5) / 60);
    const th = i * GOLDEN_ANGLE;
    pen(g, (i * 7) % PHOTOS, w / 2 + Math.cos(th) * rad, h / 2 + Math.sin(th) * rad, size, (tilt() * 2 - 1) * 0.26, 0, 1);
  }
};

const recipePainters = new Map<string, Painter>();

export function recipePainter(id: string): Painter {
  let paint = recipePainters.get(id);
  if (!paint) {
    const scenes = RECIPE_SCENES[id] ?? RECIPE_SCENES.downloads;
    paint = (cv, theme) => {
      const a = begin(cv);
      if (!a) return;
      const { g, w, h } = a;
      const pen = penFor(cv.ownerDocument, theme);
      scenes.forEach((scene, i) => pen(g, idOf(scene, scene === scenes[i - 1] ? 1 : 0), w / 2 + (i - 1) * w * 0.24, h / 2 + (i === 1 ? -2 : 2), h * 0.56, (i - 1) * 0.2, 0, 1));
    };
    recipePainters.set(id, paint);
  }
  return paint;
}
