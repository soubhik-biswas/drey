"use client";

// The workers live as long as the page and are started when it opens, so nothing is fetched once a folder is chosen.
let facts: Worker[] | null = null;
let scan: Worker | null | undefined;

export function factsWorkers(): Worker[] {
  if (!facts) {
    const n = Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 4) / 2)));
    facts = Array.from({ length: n }, () => new Worker(new URL("./facts.worker.ts", import.meta.url), { type: "module" }));
  }
  return facts;
}

export function scanWorker(): Worker | null {
  if (scan === undefined) {
    try {
      scan = new Worker(new URL("./scan.worker.ts", import.meta.url), { type: "module" });
    } catch {
      scan = null;
    }
  }
  return scan;
}

export function dropScanWorker() {
  scan?.terminate();
  scan = null;
}

export function warmWorkers() {
  if (typeof Worker === "undefined") return;
  factsWorkers();
  scanWorker();
}
