"use client";

import type { JournalOp, JournalStore, RunRecord } from "@/lib/organise/runner";

const DB = "drey-organise";
const KEEP = 5;

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore("runs", { keyPath: "id" });
      const ops = db.createObjectStore("ops", { keyPath: ["runId", "index"] });
      ops.createIndex("byRun", "runId");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      opening = null;
      reject(req.error);
    };
  });
  return opening;
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("The journal write was cancelled."));
  });
}

function result<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const journalAvailable = () => typeof indexedDB !== "undefined";

export function idbJournal(): JournalStore {
  return {
    async createRun(run, ops) {
      const db = await open();
      const tx = db.transaction(["runs", "ops"], "readwrite");
      tx.objectStore("runs").put(run);
      const store = tx.objectStore("ops");
      for (const op of ops) store.put({ ...op, runId: run.id });
      await done(tx);
      await prune(db);
    },
    async updateRun(id, patch) {
      const db = await open();
      const tx = db.transaction("runs", "readwrite");
      const runs = tx.objectStore("runs");
      const current = await result(runs.get(id) as IDBRequest<RunRecord | undefined>);
      if (current) runs.put({ ...current, ...patch });
      await done(tx);
    },
    async updateOp(runId, op) {
      const db = await open();
      const tx = db.transaction("ops", "readwrite");
      tx.objectStore("ops").put({ ...op, runId });
      await done(tx);
    },
    async getRun(id) {
      const db = await open();
      const tx = db.transaction(["runs", "ops"], "readonly");
      const run = await result(tx.objectStore("runs").get(id) as IDBRequest<RunRecord | undefined>);
      if (!run) return null;
      const ops = await result(tx.objectStore("ops").index("byRun").getAll(id) as IDBRequest<(JournalOp & { runId?: string })[]>);
      ops.sort((a, b) => a.index - b.index);
      return { run, ops: ops.map(({ runId: _, ...op }) => op) };
    },
    async latest() {
      const db = await open();
      const runs = await result(db.transaction("runs", "readonly").objectStore("runs").getAll() as IDBRequest<RunRecord[]>);
      return runs.sort((a, b) => b.created - a.created)[0] ?? null;
    },
    async remove(id) {
      const db = await open();
      await removeRuns(db, [id]);
    },
  };
}

async function removeRuns(db: IDBDatabase, ids: string[]) {
  if (!ids.length) return;
  const tx = db.transaction(["runs", "ops"], "readwrite");
  for (const id of ids) {
    tx.objectStore("runs").delete(id);
    tx.objectStore("ops").delete(IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]));
  }
  await done(tx);
}

async function prune(db: IDBDatabase) {
  const runs = await result(db.transaction("runs", "readonly").objectStore("runs").getAll() as IDBRequest<RunRecord[]>);
  const old = runs.sort((a, b) => b.created - a.created).slice(KEEP);
  await removeRuns(db, old.map((r) => r.id));
}
