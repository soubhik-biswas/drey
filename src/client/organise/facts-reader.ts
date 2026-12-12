"use client";

import { bestFirst, blurLimit, groupSimilar, type Shot } from "@/lib/organise/vision";
import { looksLikeScreenshot } from "@/lib/organise/facts";
import { hashCandidates, markDuplicates } from "@/lib/organise/duplicates";
import type { Facet, FileFacts } from "@/lib/organise/types";
import type { FactsReply, FactsRequest } from "./facts.worker";
import { factsWorkers } from "./workers";

export type Thumb = ImageBitmap | HTMLCanvasElement;

type Step = "exif" | "pixels" | "dims" | "thumb" | "hash" | "duration";

const PIXEL_ONLY = new Set(["png", "webp", "gif", "bmp", "avif"]);

function videoFacts(file: File, wantThumb: boolean): Promise<{ duration?: number; thumb?: HTMLCanvasElement }> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.muted = true;
    v.preload = "metadata";
    v.playsInline = true;
    const url = URL.createObjectURL(file);
    let settled = false;
    const finish = (r: { duration?: number; thumb?: HTMLCanvasElement }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      v.removeAttribute("src");
      v.load();
      URL.revokeObjectURL(url);
      resolve(r);
    };
    const timer = setTimeout(() => finish({ duration: Number.isFinite(v.duration) ? v.duration : undefined }), 6000);
    v.onloadedmetadata = () => {
      const duration = Number.isFinite(v.duration) ? v.duration : undefined;
      if (!wantThumb || !v.videoWidth) return finish({ duration });
      v.onseeked = () => {
        const c = document.createElement("canvas");
        c.width = c.height = 96;
        const side = Math.min(v.videoWidth, v.videoHeight);
        c.getContext("2d")?.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, 96, 96);
        finish({ duration, thumb: c });
      };
      v.currentTime = duration ? Math.min(1, duration / 2) : 0.5;
    };
    v.onerror = () => finish({});
    v.src = url;
  });
}

function markBlurry(files: FileFacts[]) {
  const limit = blurLimit(files.flatMap((f) => (f.sharpness === undefined ? [] : [f.sharpness])));
  for (const f of files) f.blurry = f.sharpness !== undefined && f.sharpness < limit;
}

type ReadOptions = {
  thumbIds?: Set<string>;
  onProgress?: (done: number, total: number) => void;
  // Called once for every file in thumbIds that was looked at, with its picture or null when there is none to show.
  onThumb?: (id: string, thumb: Thumb | null) => void;
  stop?: () => boolean;
};

let nextToken = 1;

export class FactsReader {
  private steps = new Map<string, Set<Step>>();
  private waiting = new Set<() => void>();
  private disposed = false;
  private hashes = new Map<string, string>();
  private looks = new Map<string, { hash: string; brightness: number; sharpness: number }>();
  readonly thumbs = new Map<string, Thumb>();

  constructor(private readonly fileFor: (id: string) => Promise<File>) {}

  private has(id: string, step: Step) {
    return this.steps.get(id)?.has(step) ?? false;
  }

  private mark(id: string, steps: Step[]) {
    const s = this.steps.get(id) ?? new Set<Step>();
    for (const x of steps) s.add(x);
    this.steps.set(id, s);
  }

  private queue: Promise<void> = Promise.resolve();

  // Reads share the workers, so a second read waits for the first and then skips what it already learned.
  read(files: FileFacts[], need: Set<Facet>, opts: ReadOptions = {}) {
    const run = this.queue.then(() => this.readNow(files, need, opts));
    this.queue = run.catch(() => {});
    return run;
  }

  private async readNow(files: FileFacts[], need: Set<Facet>, opts: ReadOptions) {
    if (this.disposed) return;
    const sameSize = need.has("duplicates") ? hashCandidates(files) : new Set<string>();

    type Job = { f: FileFacts; req: Omit<FactsRequest, "file" | "token">; steps: Step[]; video: boolean };
    const jobs: Job[] = [];
    for (const f of files) {
      const photo = f.kind === "image" || f.kind === "raw";
      const wantThumb = !!opts.thumbIds?.has(f.id) && !this.thumbs.has(f.id);
      const steps: Step[] = [];
      if (photo && need.has("exif") && !this.has(f.id, "exif")) steps.push("exif");
      if (photo && (need.has("tone") || need.has("similar") || need.has("sharpness")) && !this.has(f.id, "pixels")) steps.push("pixels");
      if (photo && need.has("dimensions") && !this.has(f.id, "dims")) steps.push("dims", "exif");
      if (photo && wantThumb) steps.push("thumb");
      if (sameSize.has(f.id) && !this.has(f.id, "hash")) steps.push("hash");
      const video = f.kind === "video" && ((need.has("duration") && !this.has(f.id, "duration")) || wantThumb);
      if (!steps.length && !video) continue;
      jobs.push({
        f,
        steps,
        video,
        req: {
          id: f.id,
          exif: steps.includes("exif"),
          pixels: steps.includes("pixels") || (steps.includes("dims") && PIXEL_ONLY.has(f.ext)),
          thumb: steps.includes("thumb"),
          hash: steps.includes("hash"),
        },
      });
    }

    let finished = 0;
    const total = jobs.filter((j) => j.steps.length).length + jobs.filter((j) => j.video).length;
    opts.onProgress?.(0, total);

    const stopped = () => this.disposed || !!opts.stop?.();
    const apply = (f: FileFacts, r: Omit<FactsReply, "token">) => {
      if (r.taken !== undefined) f.taken = r.taken;
      if (r.camera) f.camera = r.camera;
      if (r.hasLocation !== undefined) f.hasLocation = r.hasLocation;
      if (r.width && r.height) {
        f.width = r.width;
        f.height = r.height;
      }
      if (r.tone) f.tone = r.tone;
      if (r.thumb) this.thumbs.set(f.id, r.thumb);
      if (r.hash) this.hashes.set(f.id, r.hash);
      if (r.look) {
        this.looks.set(f.id, r.look);
        f.sharpness = r.look.sharpness;
      }
      f.screenshot = looksLikeScreenshot(f);
    };

    // Pictures for the stage go first, so the pile fills in while the rest is still being read.
    const workerJobs = jobs.filter((j) => j.steps.length).sort((a, b) => Number(b.req.thumb) - Number(a.req.thumb));
    const videoJobs = jobs.filter((j) => j.video);
    let next = 0;
    const runWorker = async (w: Worker) => {
      while (next < workerJobs.length && !stopped()) {
        const job = workerJobs[next++];
        try {
          const file = await this.fileFor(job.f.id);
          const token = nextToken++;
          const reply = await new Promise<Omit<FactsReply, "token">>((resolve) => {
            const give = () => resolve({ id: job.f.id });
            this.waiting.add(give);
            const settle = (r: Omit<FactsReply, "token">) => {
              this.waiting.delete(give);
              resolve(r);
            };
            w.onmessage = (e: MessageEvent<FactsReply>) => e.data.token === token && settle(e.data);
            w.onerror = () => settle({ id: job.f.id });
            w.postMessage({ ...job.req, token, file } satisfies FactsRequest);
          });
          if (this.disposed) return void reply.thumb?.close();
          apply(job.f, reply);
        } catch {
          // An unreadable file keeps the facts from its name, size and date.
        }
        this.mark(job.f.id, job.steps);
        if (job.req.thumb) opts.onThumb?.(job.f.id, this.thumbs.get(job.f.id) ?? null);
        opts.onProgress?.(++finished, total);
      }
    };
    let nextVideo = 0;
    const runVideo = async () => {
      while (nextVideo < videoJobs.length && !stopped()) {
        const job = videoJobs[nextVideo++];
        const wantThumb = !!opts.thumbIds?.has(job.f.id);
        try {
          const r = await videoFacts(await this.fileFor(job.f.id), wantThumb);
          if (this.disposed) return;
          if (r.duration !== undefined) job.f.duration = r.duration;
          if (r.thumb) this.thumbs.set(job.f.id, r.thumb);
        } catch {
          // Length unknown: rules about length won't match this video.
        }
        this.mark(job.f.id, ["duration"]);
        if (wantThumb) opts.onThumb?.(job.f.id, this.thumbs.get(job.f.id) ?? null);
        opts.onProgress?.(++finished, total);
      }
    };
    await Promise.all([...(workerJobs.length ? factsWorkers().map(runWorker) : []), runVideo(), runVideo()]);
    if (stopped()) return;

    if (need.has("duplicates")) markDuplicates(files, this.hashes);
    if (need.has("similar")) this.markSimilar(files);
    if (need.has("sharpness")) markBlurry(files);
  }

  // Of each burst or near-identical group, the biggest and sharpest shot stays where it is.
  private markSimilar(files: FileFacts[]) {
    const byId = new Map(files.map((f) => [f.id, f]));
    const shots: Shot[] = [];
    for (const f of files) {
      delete f.similarOf;
      const look = this.looks.get(f.id);
      if (!look || f.duplicateOf || f.screenshot) continue;
      shots.push({ id: f.id, hash: look.hash, brightness: look.brightness, landscape: (f.width ?? 1) >= (f.height ?? 1), time: f.taken });
    }
    for (const group of groupSimilar(shots)) {
      const ranked = group.map((id) => byId.get(id)!).sort(bestFirst);
      for (const f of ranked.slice(1)) f.similarOf = ranked[0].id;
    }
  }

  dispose() {
    this.disposed = true;
    // The workers are shared and stay alive; whoever was waiting on one is released and its late answer is ignored.
    for (const give of this.waiting) give();
    this.waiting.clear();
    for (const t of this.thumbs.values()) if (t instanceof ImageBitmap) t.close();
    this.thumbs.clear();
  }
}
