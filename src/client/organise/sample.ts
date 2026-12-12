"use client";

import type { DirLike } from "@/lib/organise/local-source";
import { memoryFolder } from "@/lib/organise/memory-dir";
import { paintScene, rng, type Scene } from "@/client/welcome/art";

export const SAMPLE_NAME = "Sample photos";
const HOME = "drey-smart-organise";
const SIDE = 240;

// durable: the folder is in the browser's private file system and is still there after a reload.
export type Sample = { root: DirLike; durable: boolean };

type Made = { name: string; blob: Blob; modified: number };

const PHOTOS: [Scene, number][] = [
  ["sunset", 32],
  ["dusk", 14],
  ["sea", 32],
  ["hills", 26],
  ["night", 32],
];
const SCREENSHOTS = 30;
const VIDEOS = 14;
const COPIES = 8;
const DOCUMENTS = [
  "Invoice 2026-03 Acme.pdf", "Invoice 2026-07 Northwind.pdf", "Receipt - flights.pdf", "Contract - studio rental.docx", "Budget 2026.xlsx", "Expenses Q3.csv",
  "Pitch deck.pptx", "Lecture 4 - Optics.pptx", "Thesis notes.md", "Reading list.txt", "Boarding pass.pdf", "Menu.pdf", "Assignment 3.docx", "Proposal - website.pdf",
  "Packing list.txt", "Recipe - dal.pdf", "Meeting notes.docx", "Lease.pdf",
];

export const SAMPLE_COUNT = PHOTOS.reduce((a, [, n]) => a + n, 0) + SCREENSHOTS + VIDEOS + COPIES + DOCUMENTS.length;

const pad = (n: number) => String(n).padStart(2, "0");

// A minimal EXIF block holding only the date taken, so sample photos carry a capture date like real ones.
function withDateTaken(jpeg: Blob, taken: Date): Blob {
  const stamp = `${taken.getFullYear()}:${pad(taken.getMonth() + 1)}:${pad(taken.getDate())} ${pad(taken.getHours())}:${pad(taken.getMinutes())}:${pad(taken.getSeconds())}\0`;
  const tiff = new Uint8Array(64);
  const view = new DataView(tiff.buffer);
  tiff.set([0x4d, 0x4d, 0x00, 0x2a], 0);
  view.setUint32(4, 8);
  view.setUint16(8, 1);
  view.setUint16(10, 0x8769);
  view.setUint16(12, 4);
  view.setUint32(14, 1);
  view.setUint32(18, 26);
  view.setUint16(26, 1);
  view.setUint16(28, 0x9003);
  view.setUint16(30, 2);
  view.setUint32(32, 20);
  view.setUint32(36, 44);
  for (let i = 0; i < 20; i++) tiff[44 + i] = stamp.charCodeAt(i);
  const head = new Uint8Array(10);
  head.set([0xff, 0xe1, 0x00, 72, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00]);
  return new Blob([jpeg.slice(0, 2), head, tiff, jpeg.slice(2)], { type: "image/jpeg" });
}

const encode = (c: HTMLCanvasElement, type: string) => new Promise<Blob>((resolve) => c.toBlob((b) => resolve(b ?? new Blob([])), type, 0.8));

async function paintFiles(onProgress: (done: number) => void): Promise<Made[]> {
  const r = rng(20261212);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIDE;
  const g = canvas.getContext("2d")!;
  const now = Date.now();
  const made: Made[] = [];
  const photos: Made[] = [];
  let n = 4100;
  let seed = 1000;
  for (const [scene, count] of PHOTOS) {
    for (let i = 0; i < count; i++) {
      // Hills are framed low, so the picture is mostly hillside and reads as green.
      const zoom = scene === "hills" ? 1.8 : 1;
      g.save();
      g.translate(-(zoom - 1) * SIDE * r(), -(zoom - 1) * SIDE);
      paintScene(g, scene, SIDE * zoom, (seed += 7919));
      g.restore();
      const taken = new Date(2026, photos.length % 12, 1 + Math.floor(r() * 27), 7 + Math.floor(r() * 14), Math.floor(r() * 60), Math.floor(r() * 60));
      const photo = { name: `IMG_${n++}.jpg`, blob: withDateTaken(await encode(canvas, "image/jpeg"), taken), modified: taken.getTime() };
      photos.push(photo);
      made.push(photo);
      if (made.length % 12 === 0) onProgress(made.length);
    }
  }
  for (let i = 0; i < SCREENSHOTS; i++) {
    paintScene(g, "shot", SIDE, (seed += 7919));
    const at = new Date(2026, i % 12, 1 + Math.floor(r() * 27), 8 + Math.floor(r() * 13), Math.floor(r() * 60), Math.floor(r() * 60));
    const name = `Screenshot ${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} at ${pad(at.getHours())}.${pad(at.getMinutes())}.${pad(at.getSeconds())}.png`;
    made.push({ name, blob: await encode(canvas, "image/png"), modified: at.getTime() });
    if (made.length % 12 === 0) onProgress(made.length);
  }
  for (let i = 0; i < VIDEOS; i++) made.push({ name: `IMG_${n++}.mov`, blob: new Blob([new Uint8Array(40_000 + Math.floor(r() * 160_000))], { type: "video/quicktime" }), modified: now });
  for (let i = 0; i < COPIES; i++) {
    const src = photos[(3 + i * 17) % photos.length];
    made.push({ name: src.name.replace(".jpg", " copy.jpg"), blob: src.blob, modified: src.modified });
  }
  for (const name of DOCUMENTS) made.push({ name, blob: new Blob([`${name}\n`.repeat(20 + Math.floor(r() * 400))]), modified: now });
  onProgress(made.length);
  return made;
}

async function privateHome(): Promise<DirLike> {
  const top = (await navigator.storage.getDirectory()) as unknown as DirLike;
  return top.getDirectoryHandle(HOME, { create: true });
}

// The sample folder from an earlier visit, if the browser kept it.
export async function openSample(): Promise<DirLike | null> {
  try {
    return await (await privateHome()).getDirectoryHandle(SAMPLE_NAME);
  } catch {
    return null;
  }
}

async function writePrivate(files: Made[]): Promise<DirLike> {
  const home = await privateHome();
  await home.removeEntry(SAMPLE_NAME, { recursive: true }).catch(() => {});
  const root = await home.getDirectoryHandle(SAMPLE_NAME, { create: true });
  let next = 0;
  const writer = async () => {
    while (next < files.length) {
      const f = files[next++];
      const w = await (await root.getFileHandle(f.name, { create: true })).createWritable();
      await w.write(f.blob);
      await w.close();
    }
  };
  await Promise.all(Array.from({ length: 6 }, writer));
  return root;
}

// Real files in the browser's private file system, so sorting and undo run for real without touching the person's own files.
export async function makeSample(onProgress: (done: number, total: number) => void): Promise<Sample> {
  const files = await paintFiles((done) => onProgress(done, SAMPLE_COUNT));
  try {
    return { root: await writePrivate(files), durable: true };
  } catch {
    const root = memoryFolder(SAMPLE_NAME, { caseInsensitive: true, nativeMove: true });
    for (const f of files) root.add(f.name, f.blob, f.modified);
    return { root, durable: false };
  }
}
