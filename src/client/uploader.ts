"use client";

import { api, ApiError, errorText, getLinkToken } from "./api";

export type ConflictChoice = "replace" | "keepBoth" | "skip" | "skipSame";
export type JobStatus = "queued" | "starting" | "uploading" | "conflict" | "done" | "skipped" | "error" | "cancelled" | "paused";

export type UploadJob = {
  id: string;
  file: File;
  bucketId: number;
  prefix: string;
  path: string;
  status: JobStatus;
  loaded: number;
  error?: string;
  conflict?: { suggestion: string; canReplace: boolean; existing?: { size: number; lastModified: number } };
  pausing?: boolean;
  choice?: ConflictChoice;
  key?: string;
  partInfo?: string;
  xhrs: Set<XMLHttpRequest>;
};

type StartResponse =
  | { skipped: true; key: string }
  | { id: string; key: string; mode: "single"; url: string; headers: Record<string, string> }
  | { id: string; key: string; mode: "multipart"; uploadId: string; partSize: number; partCount: number };

type Saved = { id: string; key: string; partSize: number; partCount: number; parts: Record<number, string> };

const FILES_AT_ONCE = 2;
const PARTS_AT_ONCE = 4;

function fingerprint(j: UploadJob, base = "") {
  const head = base ? `drey-request-upload:${base}` : "drey-upload";
  return `${head}:${j.bucketId}:${j.prefix}${j.path}:${j.file.size}:${j.file.lastModified}`;
}

function loadSaved(j: UploadJob, base: string): Saved | null {
  try {
    const raw = localStorage.getItem(fingerprint(j, base));
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}

function save(j: UploadJob, s: Saved | null, base: string) {
  try {
    if (s) localStorage.setItem(fingerprint(j, base), JSON.stringify(s));
    else localStorage.removeItem(fingerprint(j, base));
  } catch {}
}

export function pendingResumes(): { key: string; name: string; size: number }[] {
  const out: { key: string; name: string; size: number }[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      if (!k.startsWith("drey-upload:")) continue;
      const s = JSON.parse(localStorage.getItem(k)!) as Saved;
      const parts = k.split(":");
      out.push({ key: s.key, name: s.key.split("/").pop()!, size: Number(parts[parts.length - 2]) });
    }
  } catch {}
  return out;
}

function put(job: UploadJob, url: string, body: Blob, headers: Record<string, string>, onProgress: (n: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    job.xhrs.add(xhr);
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      job.xhrs.delete(xhr);
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.getResponseHeader("ETag") ?? "");
      else if (xhr.status === 412) reject(new ApiError(409, "Someone added a file with this name while you were uploading.", "upload_conflict"));
      else reject(new Error(`Your storage refused the upload (${xhr.status}).`));
    };
    xhr.onerror = () => {
      job.xhrs.delete(xhr);
      reject(new Error("The connection to your storage dropped. Check that browser uploads are allowed in Settings, under Storage."));
    };
    xhr.onabort = () => {
      job.xhrs.delete(xhr);
      reject(new Error("cancelled"));
    };
    xhr.send(body);
  });
}

async function retry<T>(fn: () => Promise<T>, tries = 4): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (err) {
      last = err;
      if ((err instanceof ApiError && err.status >= 400 && err.status < 500) || (err as Error).message === "cancelled") throw err;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
    }
  }
  throw last;
}

export class UploadManager {
  jobs: UploadJob[] = [];
  private listeners = new Set<() => void>();
  private onFinished = new Set<(job: UploadJob) => void>();
  private running = 0;
  private bulkChoice: ConflictChoice | null = null;

  constructor(private base = "") {}

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onDone(fn: (job: UploadJob) => void) {
    this.onFinished.add(fn);
    return () => this.onFinished.delete(fn);
  }

  private cancelProgress: (() => void) | null = null;

  private emit() {
    this.cancelProgress?.();
    this.cancelProgress = null;
    this.jobs = [...this.jobs];
    this.listeners.forEach((l) => l());
  }

  // Progress fires every few ms per request, so it repaints once a frame; the timer covers hidden tabs.
  private emitProgress() {
    if (this.cancelProgress) return;
    const fire = () => this.emit();
    const timer = setTimeout(fire, 250);
    const frame = typeof requestAnimationFrame === "function" ? requestAnimationFrame(fire) : 0;
    this.cancelProgress = () => {
      clearTimeout(timer);
      if (frame) cancelAnimationFrame(frame);
    };
  }

  add(files: { file: File; path?: string }[], bucketId: number, prefix: string, choice?: ConflictChoice) {
    for (const f of files) {
      this.jobs.push({
        choice,
        id: Math.random().toString(36).slice(2),
        file: f.file,
        bucketId,
        prefix,
        path: f.path || f.file.name,
        status: "queued",
        loaded: 0,
        xhrs: new Set(),
      });
    }
    this.emit();
    this.pump();
  }

  resolve(jobId: string, choice: ConflictChoice, applyToAll = false) {
    if (applyToAll) this.bulkChoice = choice;
    for (const j of this.jobs) {
      if (j.status === "conflict" && (j.id === jobId || applyToAll)) {
        j.choice = choice;
        j.status = "queued";
      }
    }
    this.emit();
    this.pump();
  }

  retryJob(jobId: string) {
    const j = this.jobs.find((x) => x.id === jobId);
    if (j && (j.status === "error" || j.status === "cancelled" || j.status === "paused")) {
      j.status = "queued";
      j.error = undefined;
      this.emit();
      this.pump();
    }
  }

  cancel(jobId: string) {
    const j = this.jobs.find((x) => x.id === jobId);
    if (!j) return;
    j.xhrs.forEach((x) => x.abort());
    if (j.status === "queued" || j.status === "conflict") j.status = "cancelled";
    this.emit();
  }

  pauseAll() {
    for (const j of this.jobs) {
      if (j.status === "queued") j.status = "paused";
      if (j.status === "uploading" || j.status === "starting") {
        j.pausing = true;
        j.xhrs.forEach((x) => x.abort());
      }
    }
    this.emit();
  }

  resumeAll() {
    for (const j of this.jobs) if (j.status === "paused") j.status = "queued";
    this.emit();
    this.pump();
  }

  clearFinished() {
    this.jobs = this.jobs.filter((j) => !["done", "skipped", "cancelled"].includes(j.status));
    this.bulkChoice = null;
    this.emit();
  }

  private pump() {
    while (this.running < FILES_AT_ONCE) {
      const next = this.jobs.find((j) => j.status === "queued");
      if (!next) return;
      this.running++;
      next.status = "starting";
      this.emit();
      this.run(next).finally(() => {
        this.running--;
        this.emit();
        this.pump();
      });
    }
  }

  private async run(j: UploadJob) {
    let single: string | null = null;
    try {
      const saved = loadSaved(j, this.base);
      if (saved) {
        try {
          const r = await api<{ parts: { PartNumber: number; ETag: string }[] }>(`${this.base}/uploads/${saved.id}/parts`);
          saved.parts = Object.fromEntries(r.parts.map((p) => [p.PartNumber, p.ETag]));
          j.key = saved.key;
          await this.multipart(j, saved);
          return this.finish(j);
        } catch {
          save(j, null, this.base);
        }
      }
      const choice = j.choice ?? this.bulkChoice ?? "ask";
      let start: StartResponse;
      try {
        start = await api<StartResponse>(`${this.base}/uploads/start`, {
          body: { bucket: j.bucketId, prefix: j.prefix, path: j.path, size: j.file.size, type: j.file.type, onConflict: choice },
        });
      } catch (err) {
        if (err instanceof ApiError && err.code === "upload_conflict") {
          j.status = "conflict";
          j.conflict = {
            suggestion: String(err.data?.suggestion ?? ""),
            canReplace: !!err.data?.canReplace,
            existing: err.data?.existing as { size: number; lastModified: number } | undefined,
          };
          return;
        }
        throw err;
      }
      if ("skipped" in start && start.skipped) {
        j.status = "skipped";
        j.key = start.key;
        return;
      }
      const s = start as Exclude<StartResponse, { skipped: true }>;
      j.key = s.key;
      j.status = "uploading";
      this.emit();
      if (s.mode === "single") {
        single = s.id;
        await retry(() => put(j, s.url, j.file, s.headers, (n) => ((j.loaded = n), this.emitProgress())));
        await api(`${this.base}/uploads/${s.id}/complete`, { body: {} });
        single = null;
      } else {
        const st: Saved = { id: s.id, key: s.key, partSize: s.partSize, partCount: s.partCount, parts: {} };
        save(j, st, this.base);
        await this.multipart(j, st);
      }
      this.finish(j);
    } catch (err) {
      // A single upload starts over on retry, so the old one is let go and stops holding room.
      if (single) void api(`${this.base}/uploads/${single}/abort`, { body: {} }).catch(() => {});
      if ((err as Error).message === "cancelled") {
        j.status = j.pausing ? "paused" : "cancelled";
        j.pausing = false;
        return;
      }
      if (err instanceof ApiError && err.code === "upload_conflict") {
        j.status = "conflict";
        j.conflict = { suggestion: "", canReplace: false };
        return;
      }
      j.status = "error";
      j.error = errorText(err);
    }
  }

  private finish(j: UploadJob) {
    j.status = "done";
    j.loaded = j.file.size;
    save(j, null, this.base);
    this.onFinished.forEach((f) => f(j));
  }

  private async multipart(j: UploadJob, st: Saved) {
    j.status = "uploading";
    const progress: Record<number, number> = {};
    for (const n of Object.keys(st.parts)) progress[Number(n)] = Math.min(st.partSize, j.file.size - (Number(n) - 1) * st.partSize);
    const update = (live = false) => {
      j.loaded = Object.values(progress).reduce((a, b) => a + b, 0);
      j.partInfo = `part ${Object.keys(st.parts).length} of ${st.partCount}`;
      if (live) this.emitProgress();
      else this.emit();
    };
    update();
    const todo = Array.from({ length: st.partCount }, (_, i) => i + 1).filter((n) => !st.parts[n]);
    const urls: Record<number, string> = {};
    const sign = async (nums: number[]) => {
      const r = await api<{ urls: Record<number, string> }>(`${this.base}/uploads/${st.id}/sign`, { body: { partNumbers: nums } });
      Object.assign(urls, r.urls);
    };
    let cursor = 0;
    const worker = async () => {
      while (cursor < todo.length) {
        const n = todo[cursor++];
        if (!urls[n]) await sign(todo.slice(cursor - 1, cursor + 19).filter((x) => !urls[x]));
        const start = (n - 1) * st.partSize;
        const blob = j.file.slice(start, Math.min(j.file.size, start + st.partSize));
        const etag = await retry(async () => {
          try {
            return await put(j, urls[n], blob, {}, (b) => ((progress[n] = b), update(true)));
          } catch (err) {
            delete urls[n];
            await sign([n]);
            throw err;
          }
        });
        if (!etag) throw new Error("Your storage didn't confirm part of the upload. Run Check storage in Settings and apply the browser upload fix.");
        st.parts[n] = etag;
        progress[n] = blob.size;
        save(j, st, this.base);
        update();
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARTS_AT_ONCE, todo.length) }, worker));
    await api(`${this.base}/uploads/${st.id}/complete`, {
      body: { parts: Object.entries(st.parts).map(([n, ETag]) => ({ PartNumber: Number(n), ETag })) },
    });
  }
}

let manager: UploadManager | null = null;

export function uploads(): UploadManager {
  if (!manager) manager = new UploadManager();
  return manager;
}

export async function filesFromDrop(dt: DataTransfer): Promise<{ file: File; path: string }[]> {
  const items = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean) as FileSystemEntry[];
  if (!items.length) return [...dt.files].map((file) => ({ file, path: file.name }));
  const out: { file: File; path: string }[] = [];
  const walk = async (entry: FileSystemEntry, base: string): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej));
      out.push({ file, path: base + entry.name });
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      let batch: FileSystemEntry[];
      do {
        batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
        for (const e of batch) await walk(e, base + entry.name + "/");
      } while (batch.length);
    }
  };
  for (const e of items) await walk(e, "");
  return out;
}

export function linkHeader(): string | null {
  return getLinkToken();
}
