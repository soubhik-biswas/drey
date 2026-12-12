/// <reference lib="webworker" />
import type { DirLike } from "@/lib/organise/local-source";
import { scanFolder, type ScanProgress, type ScanResult } from "@/lib/organise/scan";

export type ScanRequest = { job: number; root: FileSystemDirectoryHandle; recursive: boolean } | { job: number; cancel: true };
export type ScanReply = { job: number } & (({ type: "progress" } & ScanProgress) | ({ type: "done" } & ScanResult) | { type: "error" });

const cancelled = new Set<number>();
const post = (m: ScanReply) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (ev: MessageEvent<ScanRequest>) => {
  const req = ev.data;
  if ("cancel" in req) return void cancelled.add(req.job);
  const { job } = req;
  try {
    const result = await scanFolder(req.root as unknown as DirLike, { recursive: req.recursive, stop: () => cancelled.has(job), onProgress: (p) => post({ job, type: "progress", ...p }) });
    if (!cancelled.has(job)) post({ job, type: "done", ...result });
  } catch {
    post({ job, type: "error" });
  }
  cancelled.delete(job);
};
