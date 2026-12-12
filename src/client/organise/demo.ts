"use client";

import { memoryFolder, type MemDir } from "@/lib/organise/memory-dir";
import type { FileFacts } from "@/lib/organise/types";

type Painter = (g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, w: number, h: number) => void;

let seed = 7;
const rand = (a: number, b: number) => {
  seed = (seed * 16807) % 2147483647;
  return a + ((seed - 1) / 2147483646) * (b - a);
};
const pick = <T,>(list: T[]) => list[Math.floor(rand(0, list.length))];

function grad(g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, h: number, stops: [number, string][]) {
  const gr = g.createLinearGradient(0, 0, 0, h);
  for (const [o, c] of stops) gr.addColorStop(o, c);
  return gr;
}

const PAINT: Record<string, Painter> = {
  golden: (g, w, h) => {
    const horizon = h * rand(0.58, 0.7);
    g.fillStyle = grad(g, horizon, [[0, `hsl(${rand(20, 38)},85%,${rand(60, 70)}%)`], [0.7, `hsl(${rand(28, 40)},95%,${rand(66, 74)}%)`], [1, "hsl(45,100%,82%)"]]);
    g.fillRect(0, 0, w, horizon);
    const sx = rand(w * 0.25, w * 0.75);
    const glow = g.createRadialGradient(sx, horizon, 2, sx, horizon, w * 0.45);
    glow.addColorStop(0, "rgba(255,236,170,.9)");
    glow.addColorStop(1, "rgba(255,200,120,0)");
    g.fillStyle = glow;
    g.fillRect(0, 0, w, horizon);
    g.fillStyle = "#fff2c4";
    g.beginPath();
    g.arc(sx, horizon, rand(7, 11), Math.PI, 0);
    g.fill();
    g.fillStyle = grad(g, h, [[0, `hsl(${rand(18, 28)},70%,48%)`], [1, `hsl(${rand(8, 18)},60%,30%)`]]);
    g.fillRect(0, horizon, w, h - horizon);
    g.fillStyle = "rgba(255,226,150,.75)";
    for (let y = horizon + 3; y < h; y += 4) g.fillRect(sx - rand(4, 12), y, rand(8, 24), 1.4);
    if (rand(0, 1) < 0.6) {
      const px = rand(0, 1) < 0.5 ? rand(6, w * 0.2) : rand(w * 0.8, w - 6);
      g.strokeStyle = g.fillStyle = "rgba(45,20,15,.9)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(px, h);
      g.quadraticCurveTo(px + 3, h * 0.6, px + 1, h * 0.32);
      g.stroke();
      for (let k = 0; k < 5; k++) {
        const a = -Math.PI / 2 + (k - 2) * 0.6;
        g.beginPath();
        g.ellipse(px + 1 + Math.cos(a) * 8, h * 0.32 + Math.sin(a) * 4 + 3, 9, 2.2, a, 0, 7);
        g.fill();
      }
    }
  },
  night: (g, w, h) => {
    g.fillStyle = grad(g, h, [[0, "#050817"], [1, `hsl(${rand(225, 250)},45%,${rand(16, 22)}%)`]]);
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#fff";
    for (let i = 0; i < 30; i++) {
      g.globalAlpha = rand(0.3, 1);
      g.fillRect(rand(0, w), rand(0, h * 0.6), 1, 1);
    }
    g.globalAlpha = 1;
    const mx = rand(12, w - 12);
    g.fillStyle = "#f4f1df";
    g.beginPath();
    g.arc(mx, rand(10, 18), 6, 0, 7);
    g.fill();
    if (rand(0, 1) < 0.5) {
      g.fillStyle = "#070b22";
      g.beginPath();
      g.arc(mx + 3, rand(8, 16), 5.5, 0, 7);
      g.fill();
    }
    let x = -2;
    while (x < w) {
      const bw = rand(7, 15);
      const bh = rand(h * 0.18, h * 0.5);
      g.fillStyle = "#03050d";
      g.fillRect(x, h - bh, bw, bh);
      for (let wy = h - bh + 3; wy < h - 2; wy += 4)
        for (let wx = x + 2; wx < x + bw - 2; wx += 3) {
          if (rand(0, 1) < 0.35) {
            g.fillStyle = `hsla(${rand(38, 50)},100%,${rand(60, 75)}%,.9)`;
            g.fillRect(wx, wy, 1.4, 1.6);
          }
        }
      x += bw + rand(0, 2);
    }
  },
  sky: (g, w, h) => {
    const horizon = h * rand(0.5, 0.62);
    g.fillStyle = grad(g, horizon, [[0, `hsl(${rand(200, 214)},78%,${rand(52, 62)}%)`], [1, `hsl(${rand(195, 205)},70%,80%)`]]);
    g.fillRect(0, 0, w, horizon);
    g.fillStyle = "rgba(255,255,255,.92)";
    for (let c = 0; c < 2; c++) {
      const cx = rand(10, w - 10);
      const cy = rand(8, horizon * 0.6);
      for (let k = 0; k < 4; k++) {
        g.beginPath();
        g.ellipse(cx + (k - 1.5) * 6, cy + (k % 2 ? -2 : 1), rand(5, 8), rand(3, 5), 0, 0, 7);
        g.fill();
      }
    }
    const sand = rand(0, 1) < 0.5;
    const shore = sand ? h * rand(0.86, 0.92) : h;
    g.fillStyle = grad(g, h, [[0, `hsl(${rand(196, 206)},75%,45%)`], [1, `hsl(${rand(205, 215)},70%,30%)`]]);
    g.fillRect(0, horizon, w, shore - horizon);
    g.strokeStyle = "rgba(255,255,255,.45)";
    g.lineWidth = 1;
    for (let y = horizon + 5; y < shore - 2; y += 5) {
      g.beginPath();
      for (let x = 0; x <= w; x += 6) g.lineTo(x, y + Math.sin(x / 5 + y) * 1);
      g.stroke();
    }
    if (sand) {
      g.fillStyle = "hsl(40,45%,78%)";
      g.fillRect(0, shore, w, h - shore);
    }
  },
  green: (g, w, h) => {
    g.fillStyle = grad(g, h * 0.3, [[0, "hsl(80,30%,84%)"], [1, "hsl(90,30%,78%)"]]);
    g.fillRect(0, 0, w, h * 0.3);
    for (let layer = 0; layer < 3; layer++) {
      g.fillStyle = `hsl(${rand(95, 125)},${rand(35, 50)}%,${44 - layer * 8}%)`;
      const base = h * (0.28 + layer * 0.16);
      g.beginPath();
      g.moveTo(0, h);
      for (let x = 0; x <= w; x += 8) g.lineTo(x, base + Math.sin(x / rand(14, 22) + layer) * 6);
      g.lineTo(w, h);
      g.fill();
    }
    for (let t = 0; t < 5; t++) {
      const tx = rand(4, w - 4);
      const ty = rand(h * 0.45, h * 0.85);
      g.fillStyle = "hsl(30,30%,25%)";
      g.fillRect(tx - 1, ty, 2, 7);
      g.fillStyle = `hsl(${rand(100, 135)},45%,${rand(22, 32)}%)`;
      g.beginPath();
      g.arc(tx, ty - 2, rand(4, 7), 0, 7);
      g.fill();
    }
  },
  everyday: (g, w, h) => {
    g.fillStyle = `hsl(${rand(25, 40)},${rand(6, 10)}%,${rand(56, 64)}%)`;
    g.fillRect(0, 0, w, h);
    const table = h * rand(0.6, 0.72);
    if (rand(0, 1) < 0.5) {
      g.fillStyle = `hsl(${rand(195, 210)},20%,72%)`;
      g.fillRect(w * rand(0.55, 0.65), h * 0.1, w * 0.3, table * 0.6);
      g.fillStyle = `hsl(30,6%,${rand(40, 48)}%)`;
      g.fillRect(0, table, w, h - table);
      g.fillStyle = "hsl(0,0%,94%)";
      g.beginPath();
      g.ellipse(w * 0.35, table + 2, 13, 3.5, 0, 0, 7);
      g.fill();
      g.fillStyle = `hsl(${rand(0, 360)},18%,${rand(45, 60)}%)`;
      g.fillRect(w * 0.35 - 5, table - 12, 10, 12);
      g.fillStyle = `hsl(${rand(0, 360)},12%,${rand(35, 50)}%)`;
      g.fillRect(w * rand(0.05, 0.15), table - rand(14, 22), rand(10, 16), 30);
    } else {
      const px = rand(w * 0.3, w * 0.7);
      g.fillStyle = `hsl(${rand(0, 360)},${rand(10, 22)}%,${rand(30, 45)}%)`;
      g.beginPath();
      g.ellipse(px, h + 4, 22, h * 0.42, 0, Math.PI, 0);
      g.fill();
      g.fillStyle = `hsl(${rand(20, 30)},${rand(25, 40)}%,${rand(45, 70)}%)`;
      g.beginPath();
      g.arc(px, h * 0.42, 10, 0, 7);
      g.fill();
      g.fillStyle = `hsl(${rand(20, 35)},${rand(15, 30)}%,${rand(12, 30)}%)`;
      g.beginPath();
      g.arc(px, h * 0.38, 10.5, Math.PI * 1.05, Math.PI * 1.95);
      g.fill();
    }
  },
  screen: (g, w, h) => {
    g.fillStyle = rand(0, 1) < 0.7 ? "#f5f5f7" : "#1c1c1e";
    g.fillRect(0, 0, w, h);
    g.fillStyle = `hsl(${rand(0, 360)},70%,58%)`;
    g.fillRect(4, 6, w - 8, 10);
    g.fillStyle = "#c8c8d0";
    for (let y = 22; y < h - 6; y += 9) g.fillRect(4, y, rand(14, w - 8), 5);
  },
  video: (g, w, h) => {
    g.fillStyle = grad(g, h, [[0, `hsl(${rand(0, 360)},35%,${rand(30, 45)}%)`], [1, `hsl(${rand(0, 360)},30%,${rand(12, 22)}%)`]]);
    g.fillRect(0, 0, w, h);
    g.fillStyle = "rgba(255,255,255,.85)";
    g.beginPath();
    g.moveTo(w / 2 - 8, h / 2 - 11);
    g.lineTo(w / 2 + 12, h / 2);
    g.lineTo(w / 2 - 8, h / 2 + 11);
    g.fill();
  },
};

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function retouch(src: HTMLCanvasElement, filter: string, dx = 0, dy = 0): HTMLCanvasElement {
  const c = canvas(src.width, src.height);
  const g = c.getContext("2d")!;
  g.filter = filter;
  g.drawImage(src, dx - 3, dy - 3, src.width + 6, src.height + 6);
  return c;
}

const toBlob = (c: HTMLCanvasElement, type: string) =>
  new Promise<Blob>((resolve) => c.toBlob((b) => resolve(b ?? new Blob([])), type, 0.72));

const CAMERAS = ["Apple iPhone 15 Pro", "Google Pixel 8", "Sony ILCE-7M4", "Fujifilm X-T5", "Canon EOS R6"];
const DOCS = [
  "Invoice 2026-03 Acme.pdf", "Invoice 2026-07 Northwind.pdf", "Receipt - flights.pdf", "Contract - Studio rental.docx", "NDA Brightside.pdf",
  "Budget 2026.xlsx", "Expenses Q3.csv", "Pitch deck.key", "Lecture 4 - Optics.pptx", "Thesis notes.md", "Reading list.txt", "Boarding pass.pdf",
  "Menu.pdf", "Assignment 3.docx", "Proposal - Website.pdf",
];
const OTHERS = ["Figma-Setup.dmg", "Zoom.pkg", "photos-backup.zip", "fonts.zip", "Inter.ttf", "logo.psd", "app.ts", "analysis.py", "song demo.mp3", "voice note 12.m4a", "README"];

export type Demo = { root: MemDir; hints: Map<string, Partial<FileFacts>>; thumbs: Map<string, HTMLCanvasElement> };

export async function makeDemo(onProgress?: (done: number, total: number) => void): Promise<Demo> {
  seed = 7;
  const root = memoryFolder("Camera roll", { caseInsensitive: true, nativeMove: true });
  const hints = new Map<string, Partial<FileFacts>>();
  const thumbs = new Map<string, HTMLCanvasElement>();
  const plan: { kind: string; count: number }[] = [
    { kind: "golden", count: 70 },
    { kind: "night", count: 55 },
    { kind: "sky", count: 70 },
    { kind: "green", count: 40 },
    { kind: "everyday", count: 60 },
    { kind: "screen", count: 30 },
    { kind: "video", count: 36 },
  ];
  const total = plan.reduce((a, p) => a + p.count, 0);
  let made = 0;
  let n = 4100;
  const photos: { name: string; blob: Blob; thumb: HTMLCanvasElement; taken: number; art: HTMLCanvasElement }[] = [];
  for (const { kind, count } of plan) {
    for (let i = 0; i < count; i++) {
      const taken = new Date(2023 + Math.floor(rand(0, 4)), Math.floor(rand(0, 12)), 1 + Math.floor(rand(0, 27)), Math.floor(rand(7, 22)), Math.floor(rand(0, 59))).getTime();
      if (kind === "screen") {
        const c = canvas(48, 104);
        PAINT.screen(c.getContext("2d")!, 48, 104);
        const d = new Date(taken);
        const name = `Screenshot ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} at ${d.getHours()}.${String(d.getMinutes()).padStart(2, "0")}.png`;
        root.add(name, await toBlob(c, "image/png"), taken);
        hints.set(name, { taken });
        const t = canvas(96, 96);
        t.getContext("2d")!.drawImage(c, 0, 26, 48, 48, 0, 0, 96, 96);
        thumbs.set(name, t);
      } else if (kind === "video") {
        const name = `IMG_${n++}.MOV`;
        const t = canvas(96, 96);
        PAINT.video(t.getContext("2d")!, 96, 96);
        root.add(name, new Blob([new Uint8Array(4096 + Math.floor(rand(0, 8000)))], { type: "video/quicktime" }), taken);
        hints.set(name, { taken, duration: pick([3, 6, 8, 14, 22, 35, 48, 75, 140, 310]) });
        thumbs.set(name, t);
      } else {
        const tall = rand(0, 1) < 0.25;
        const w = tall ? 72 : 96;
        const h = tall ? 96 : 72;
        const sharp = canvas(w * 2, h * 2);
        const pen = sharp.getContext("2d")!;
        pen.scale(2, 2);
        PAINT[kind](pen, w, h);
        const c = (kind === "everyday" || kind === "green") && rand(0, 1) < 0.16 ? retouch(sharp, "blur(5px)") : sharp;
        const name = `IMG_${n++}.jpg`;
        const blob = await toBlob(c, "image/jpeg");
        root.add(name, blob, taken);
        hints.set(name, { taken, camera: pick(CAMERAS), hasLocation: rand(0, 1) < 0.4, width: w * 42, height: h * 42 });
        const t = canvas(96, 96);
        const side = Math.min(w, h);
        t.getContext("2d")!.drawImage(c, w - side, h - side, side * 2, side * 2, 0, 0, 96, 96);
        thumbs.set(name, t);
        photos.push({ name, blob, thumb: t, taken, art: c });
      }
      if (++made % 20 === 0) onProgress?.(made, total);
    }
  }
  const lead = photos.filter((p) => !p.name.includes("copy"));
  for (let b = 0; b < 6; b++) {
    const src = lead[Math.floor(rand(0, lead.length))];
    for (let k = 1; k <= 2; k++) {
      const frame = retouch(src.art, `brightness(${rand(0.93, 1.07).toFixed(2)})`, rand(-2, 2), rand(-2, 2));
      const name = `IMG_${n++}.jpg`;
      root.add(name, await toBlob(frame, "image/jpeg"), src.taken + k * 400);
      hints.set(name, { ...hints.get(src.name), taken: src.taken + k * 400 });
      thumbs.set(name, src.thumb);
    }
  }
  for (let i = 0; i < 18; i++) {
    const src = photos[Math.floor(rand(0, photos.length))];
    const name = src.name.replace(".jpg", i % 3 ? ` copy ${(i % 3) + 1}.jpg` : " copy.jpg");
    if (root.find(name)) continue;
    root.add(name, src.blob, src.taken);
    hints.set(name, { ...hints.get(src.name) });
    thumbs.set(name, src.thumb);
  }
  for (const name of [...DOCS, ...OTHERS]) {
    const when = new Date(2024 + Math.floor(rand(0, 3)), Math.floor(rand(0, 12)), 1 + Math.floor(rand(0, 27))).getTime();
    root.add(name, new Blob([`${name}\n`.repeat(20 + Math.floor(rand(0, 400)))]), when);
  }
  onProgress?.(total, total);
  return { root, hints, thumbs };
}
