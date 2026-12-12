"use client";

import type { StageModel } from "@/lib/organise/summary";
import { createSortScene, layoutReel, printPen, type ScenePalette } from "./scene";

export const REEL_PIXELS = { width: 540, height: 960 };

const TYPES = ["video/webm;codecs=vp9", "video/webm", "video/mp4"];
const PLAY_AT = 0.8;
const GATHER_AT = 6.6;
const LOOP_AT = 7.6;
const STILL_SECONDS = 2;

export function reelType(): string | null {
  if (typeof MediaRecorder === "undefined" || typeof HTMLCanvasElement.prototype.captureStream !== "function") return null;
  return TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? null;
}

export type ReelFile = { url: string; name: string };
export type Reel = { record: () => Promise<ReelFile | null>; setPalette: (p: ScenePalette) => void; destroy: () => void };

export type ReelInput = { atlas: HTMLCanvasElement; prints: number; model: StageModel; palette: ScenePalette; reduced: () => boolean; font: string };

// A looping 9:16 replay of the sort. It draws pictures, folder names and counts, and never a file name.
export function createReel(canvas: HTMLCanvasElement, input: ReelInput): Reel {
  const doc = canvas.ownerDocument;
  const win = doc.defaultView ?? window;
  let pal = input.palette;
  const pen = printPen(doc, () => input.atlas, () => pal);
  const scene = createSortScene(canvas, {
    layout: (n) => layoutReel(canvas.width, n),
    palette: () => pal,
    pen: pen.draw,
    reduced: input.reduced,
    font: input.font,
    fillBackground: true,
  });
  let t = 0;
  let last = 0;
  let id = 0;
  let dead = false;
  let rec: MediaRecorder | null = null;
  let url: string | null = null;

  function restart() {
    t = 0;
    scene.reset();
    scene.setPlan(input.model);
    scene.showAll();
    scene.cards(true);
    scene.shift(true, true);
  }

  const stopRecording = () => {
    if (rec && rec.state !== "inactive") rec.stop();
  };

  function frame(now: number) {
    if (dead) return;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    const before = t;
    t += dt;
    if (input.reduced()) {
      if (scene.phase() !== "sorted") scene.place();
      if (t >= STILL_SECONDS) stopRecording();
    } else {
      if (before < PLAY_AT && t >= PLAY_AT) scene.play();
      if (before < GATHER_AT && t >= GATHER_AT) {
        stopRecording();
        scene.gather();
      }
      if (t >= LOOP_AT) t = 0;
    }
    scene.step(dt);
    scene.render();
    id = win.requestAnimationFrame(frame);
  }

  scene.load(input.prints);
  for (let i = 0; i < input.prints; i++) scene.ready(i);
  scene.setLabels({ caption: "", doneTag: "", showNew: false });
  restart();
  scene.render();
  id = win.requestAnimationFrame(frame);

  return {
    record() {
      const type = reelType();
      if (!type || rec) return Promise.resolve(null);
      const chunks: Blob[] = [];
      const stream = canvas.captureStream(30);
      const r = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6_000_000 });
      rec = r;
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const done = new Promise<ReelFile | null>((resolve) => {
        r.onstop = () => {
          rec = null;
          stream.getTracks().forEach((track) => track.stop());
          if (dead || !chunks.length) return resolve(null);
          if (url) URL.revokeObjectURL(url);
          url = URL.createObjectURL(new Blob(chunks, { type: type.split(";")[0] }));
          resolve({ url, name: `drey-sort-reel.${type.includes("mp4") ? "mp4" : "webm"}` });
        };
      });
      restart();
      scene.render();
      r.start();
      return done;
    },
    setPalette(p) {
      pal = p;
      pen.retheme();
    },
    destroy() {
      dead = true;
      win.cancelAnimationFrame(id);
      stopRecording();
      if (url) URL.revokeObjectURL(url);
    },
  };
}
