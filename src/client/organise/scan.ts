"use client";

import type { DirLike } from "@/lib/organise/local-source";
import { scanFolder, type ScanProgress, type ScanResult } from "@/lib/organise/scan";
import type { ScanReply, ScanRequest } from "./scan.worker";
import { dropScanWorker, scanWorker } from "./workers";

export type Scan = { result: Promise<ScanResult>; cancel: () => void };

const isRealFolder = (root: DirLike) => typeof FileSystemDirectoryHandle !== "undefined" && root instanceof FileSystemDirectoryHandle;

let nextJob = 1;

// Walks the folder off the main thread. A folder that only exists in memory, or a worker that can't start, is walked here instead.
export function startScan(root: DirLike, recursive: boolean, onProgress: (p: ScanProgress) => void): Scan {
  let stopped = false;
  const here = () => scanFolder(root, { recursive, onProgress, stop: () => stopped });
  const w = isRealFolder(root) && typeof Worker !== "undefined" ? scanWorker() : null;
  if (!w) return { result: here(), cancel: () => (stopped = true) };

  const job = nextJob++;
  const send = (m: ScanRequest) => w.postMessage(m);
  const result = new Promise<ScanResult>((resolve, reject) => {
    const finish = () => {
      w.removeEventListener("message", onMessage);
      w.removeEventListener("error", fallBack);
    };
    function fallBack() {
      finish();
      dropScanWorker();
      if (!stopped) here().then(resolve, reject);
    }
    function onMessage(e: MessageEvent<ScanReply>) {
      const m = e.data;
      if (m.job !== job || stopped) return;
      if (m.type === "progress") return onProgress(m);
      if (m.type === "error") return fallBack();
      finish();
      resolve(m);
    }
    w.addEventListener("message", onMessage);
    w.addEventListener("error", fallBack);
    try {
      send({ job, root: root as unknown as FileSystemDirectoryHandle, recursive });
    } catch {
      fallBack();
    }
  });
  return {
    result,
    cancel: () => {
      stopped = true;
      send({ job, cancel: true });
    },
  };
}

// Opens a file by its path inside the folder, so nothing has to hold a handle for every file.
export function fileOpener(root: DirLike): (id: string) => Promise<File> {
  const dirs = new Map<string, Promise<DirLike>>();
  const open = (dir: string[]): Promise<DirLike> => {
    if (!dir.length) return Promise.resolve(root);
    const key = dir.join("/");
    let p = dirs.get(key);
    if (!p) {
      p = open(dir.slice(0, -1)).then((parent) => parent.getDirectoryHandle(dir[dir.length - 1]));
      p.catch(() => dirs.delete(key));
      dirs.set(key, p);
    }
    return p;
  };
  return async (id) => {
    const parts = id.split("/");
    const dir = await open(parts.slice(0, -1));
    return (await dir.getFileHandle(parts[parts.length - 1])).getFile();
  };
}
