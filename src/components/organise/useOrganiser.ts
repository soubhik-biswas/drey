"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { facetsNeeded } from "@/lib/organise/engine";
import { canWrite, localSource, type DirLike, type FileLike } from "@/lib/organise/local-source";
import { memoryFolder, type MemDir } from "@/lib/organise/memory-dir";
import { memoryJournal } from "@/lib/organise/journal-memory";
import { makePlan } from "@/lib/organise/planner";
import { applyRun, startRun, undoRun, type JournalStore, type RunRecord, type RunSummary, type Source, type SourceRef } from "@/lib/organise/runner";
import { scanFolder } from "@/lib/organise/scan";
import { clonePack, recipeById } from "@/lib/organise/templates";
import type { Facet, FileFacts, Rule, RulePack } from "@/lib/organise/types";
import { FactsReader } from "@/client/organise/facts-reader";
import { idbJournal, journalAvailable } from "@/client/organise/journal-idb";
import { makeDemo } from "@/client/organise/demo";
import { dreySource, scanCloud } from "@/client/organise/drey-source";
import type { SceneTile } from "@/client/organise/sort-scene";
import { KIND_HUE } from "./labels";

export type Phase = "start" | "preparing" | "scanning" | "ready" | "applying" | "applied" | "undoing" | "undone";

export type Origin =
  | { kind: "local"; handle: DirLike; name: string }
  | { kind: "demo"; root: MemDir; name: string; hints: Map<string, Partial<FileFacts>>; thumbs: Map<string, HTMLCanvasElement> }
  | { kind: "readonly"; root: MemDir; name: string }
  | { kind: "drey"; bucket: number; prefix: string; name: string };

export type Busy = { label: string; done: number; total: number } | null;

const TILE_LIMIT = 420;
const DISMISSED = "drey-organise-dismissed";
const now = () => Date.now();

function pickTiles(files: FileFacts[]): FileFacts[] {
  if (files.length <= TILE_LIMIT) return files;
  const visual = files.filter((f) => f.kind === "image" || f.kind === "raw" || f.kind === "video");
  const rest = files.filter((f) => !visual.includes(f));
  const step = (list: FileFacts[], n: number) => (list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.floor((i * list.length) / n)]));
  const v = step(visual, Math.round(TILE_LIMIT * 0.8));
  return [...v, ...step(rest, TILE_LIMIT - v.length)];
}

let memoryStore: JournalStore | null = null;
const START_RECIPE = "downloads";
const demoJournal = () => (memoryStore ??= memoryJournal());

export function useOrganiser() {
  const [phase, setPhase] = useState<Phase>("start");
  const [origin, setOrigin] = useState<Origin | null>(null);
  const [files, setFiles] = useState<FileFacts[]>([]);
  const [dirs, setDirs] = useState<string[][]>([]);
  const [scanNote, setScanNote] = useState<{ skipped: number; unreadable: number; truncated: boolean }>({ skipped: 0, unreadable: 0, truncated: false });
  const [recursive, setRecursive] = useState(false);
  const [pack, setPack] = useState<RulePack>(() => clonePack(recipeById(START_RECIPE)!.pack));
  const [recipeId, setRecipeId] = useState<string | null>(START_RECIPE);
  const [copyInstead, setCopyInstead] = useState(false);
  const [factsVersion, setFactsVersion] = useState(0);
  const [busy, setBusy] = useState<Busy>(null);
  const [reads, setReads] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<RunSummary | null>(null);
  const [run, setRun] = useState<RunRecord | null>(null);
  const [resume, setResume] = useState<RunRecord | null>(null);
  const [tiles, setTiles] = useState<SceneTile[]>([]);

  const reader = useRef<FactsReader | null>(null);
  const handles = useRef(new Map<string, FileLike>());
  const generation = useRef(0);
  const stopRef = useRef(false);
  const facetsDone = useRef(new Set<Facet>());
  const tileById = useRef(new Map<string, SceneTile>());
  const pending = useRef<Busy>(null);
  const frame = useRef(0);

  const report = useCallback((b: Busy) => {
    pending.current = b;
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      setBusy(pending.current);
    });
  }, []);

  const rules = pack.rules;
  const plan = useMemo(
    () => makePlan(files, rules, { now: now(), copyInstead, existingDirs: dirs }),
    // factsVersion stands for facts filled in place as they arrive.
    [files, rules, copyInstead, dirs, factsVersion],
  );

  const readFacts = useCallback(async (list: FileFacts[], need: Set<Facet>, gen: number, thumbIds?: Set<string>) => {
    const r = reader.current;
    if (!r) return;
    const label = need.has("duplicates") ? "Looking for duplicate copies" : need.has("tone") ? "Reading colours" : need.has("duration") ? "Reading video lengths" : "Reading photo dates";
    setReads((n) => n + 1);
    try {
      await r.read(list, need, {
        thumbIds,
        stop: () => gen !== generation.current,
        onProgress: (done, total) => {
          if (gen !== generation.current) return;
          report(total ? { label, done, total } : null);
          if (done % 40 === 0) setFactsVersion((v) => v + 1);
        },
      });
      if (gen !== generation.current) return;
      for (const f of need) facetsDone.current.add(f);
      for (const [id, thumb] of r.thumbs) {
        const t = tileById.current.get(id);
        if (t && !t.thumb) t.thumb = thumb;
      }
      report(null);
      setFactsVersion((v) => v + 1);
    } finally {
      setReads((n) => n - 1);
    }
  }, [report]);

  const load = useCallback(
    async (next: Origin, deep: boolean) => {
      const gen = ++generation.current;
      reader.current?.dispose();
      reader.current = null;
      facetsDone.current = new Set();
      tileById.current = new Map();
      setOrigin(next);
      setError(null);
      setSummary(null);
      setRun(null);
      setTiles([]);
      setFiles([]);
      setPhase("scanning");
      report({ label: "Looking through the folder", done: 0, total: 0 });
      try {
        let found: FileFacts[];
        let foundDirs: string[][];
        if (next.kind === "drey") {
          const r = await scanCloud(next.bucket, next.prefix, deep);
          found = r.files;
          foundDirs = r.dirs;
          setScanNote({ skipped: 0, unreadable: 0, truncated: r.truncated });
          handles.current = new Map();
        } else {
          const root = next.kind === "local" ? next.handle : next.root;
          const r = await scanFolder(root, { recursive: deep, stop: () => gen !== generation.current, onProgress: (n) => report({ label: "Looking through the folder", done: n, total: 0 }) });
          found = r.files;
          foundDirs = r.dirs;
          handles.current = r.handles;
          setScanNote({ skipped: r.skipped, unreadable: r.unreadable, truncated: r.truncated });
          if (next.kind === "demo") {
            for (const f of found) Object.assign(f, next.hints.get(f.id));
          }
        }
        if (gen !== generation.current) return;
        const sample = pickTiles(found);
        const list: SceneTile[] = sample.map((f) => {
          const t: SceneTile = { id: f.id, label: f.ext || f.kind, hue: KIND_HUE[f.kind], thumb: next.kind === "demo" ? next.thumbs.get(f.id) : undefined };
          tileById.current.set(f.id, t);
          return t;
        });
        setFiles(found);
        setDirs(foundDirs);
        setTiles(list);
        setPhase("ready");
        report(null);
        if (next.kind !== "drey") {
          reader.current = new FactsReader(async (id) => {
            const h = handles.current.get(id);
            if (!h) throw new Error("gone");
            return h.getFile();
          });
          const need = new Set<Facet>(["exif", ...facetsNeeded(pack.rules)]);
          await readFacts(found, need, gen, new Set(sample.filter((f) => !tileById.current.get(f.id)?.thumb).map((f) => f.id)));
        } else {
          for (const f of ["exif", "tone", "duplicates", "duration", "dimensions"] as Facet[]) facetsDone.current.add(f);
        }
      } catch (e) {
        if (gen !== generation.current) return;
        setPhase("start");
        report(null);
        setError(e instanceof Error && e.message ? e.message : "That folder couldn't be read.");
      }
    },
    [pack.rules, readFacts, report],
  );

  // Rules that need new facts (colours, lengths, duplicates) read them as soon as they are added.
  useEffect(() => {
    if (phase !== "ready" || !origin || origin.kind === "drey" || !reader.current) return;
    const need = new Set([...facetsNeeded(rules)].filter((f) => !facetsDone.current.has(f)));
    if (!need.size) return;
    void readFacts(files, need, generation.current);
  }, [rules, phase, origin, files, readFacts]);

  useEffect(() => {
    if (!journalAvailable()) return;
    idbJournal()
      .latest()
      .then((r) => {
        if (!r) return;
        const dismissed = localStorage.getItem(DISMISSED);
        const interrupted = r.state === "applying" || r.state === "undoing";
        const recent = r.state === "applied" && now() - (r.finished ?? r.created) < 7 * 86_400_000 && dismissed !== r.id;
        if (interrupted || recent) setResume(r);
      })
      .catch(() => {});
    return () => {
      generation.current++;
      reader.current?.dispose();
    };
  }, []);

  const chooseFolder = useCallback(async () => {
    setError(null);
    const picker = (window as unknown as { showDirectoryPicker?: (o: object) => Promise<DirLike> }).showDirectoryPicker;
    if (picker) {
      try {
        const handle = await picker({ mode: "readwrite", id: "drey-organise" });
        await load({ kind: "local", handle, name: handle.name }, recursive);
      } catch (e) {
        if ((e as { name?: string }).name !== "AbortError") setError("That folder couldn't be opened. Try again, or pick a folder inside your home folder.");
      }
      return;
    }
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.setAttribute("webkitdirectory", "");
    input.onchange = () => {
      const list = [...(input.files ?? [])];
      if (!list.length) return;
      const top = list[0].webkitRelativePath.split("/")[0] || "Folder";
      const root = memoryFolder(top);
      for (const f of list) {
        const rel = f.webkitRelativePath.split("/").slice(1).join("/");
        if (rel) root.add(rel, f, f.lastModified);
      }
      void load({ kind: "readonly", root, name: top }, true);
    };
    input.click();
  }, [load, recursive]);

  const dropFolder = useCallback(
    async (dt: DataTransfer) => {
      const item = [...dt.items].find((i) => i.kind === "file");
      if (!item) return;
      const get = (item as DataTransferItem & { getAsFileSystemHandle?: () => Promise<{ kind: string; name: string } | null> }).getAsFileSystemHandle;
      if (get) {
        const h = await get.call(item);
        if (h?.kind === "directory") return load({ kind: "local", handle: h as unknown as DirLike, name: h.name }, recursive);
      }
      setError("Drop a folder, not a single file. In Safari and Firefox, use Choose a folder instead.");
    },
    [load, recursive],
  );

  const pickRecipe = useCallback((id: string) => {
    const r = recipeById(id);
    if (!r) return;
    setRecipeId(id);
    setPack(clonePack(r.pack));
  }, []);

  const tryDemo = useCallback(async () => {
    setError(null);
    const gen = ++generation.current;
    setPhase("preparing");
    report({ label: "Making sample files", done: 0, total: 0 });
    const demo = await makeDemo((done, total) => report({ label: "Making sample files", done, total }));
    if (gen !== generation.current) return;
    // Sample photos show off the colour sort best, unless the visitor already chose rules.
    if (recipeId === START_RECIPE) pickRecipe("colour");
    await load({ kind: "demo", root: demo.root, name: demo.root.name, hints: demo.hints, thumbs: demo.thumbs }, false);
  }, [load, report, recipeId, pickRecipe]);

  const openCloud = useCallback(
    (bucket: number, prefix: string, name: string) => load({ kind: "drey", bucket, prefix, name }, recursive),
    [load, recursive],
  );

  const changeRecursive = useCallback(
    (deep: boolean) => {
      setRecursive(deep);
      if (origin && phase === "ready") void load(origin, deep);
    },
    [origin, phase, load],
  );

  const rescan = useCallback(() => origin && load(origin, recursive), [origin, recursive, load]);

  const setRules = useCallback((next: Rule[], name?: string) => {
    setRecipeId(null);
    setPack((p) => ({ version: 1, name: name ?? p.name, rules: next }));
  }, []);

  const loadPack = useCallback((p: RulePack) => {
    setRecipeId(null);
    setPack(p);
  }, []);

  function sourceFor(o: Origin): { source: Source; ref: SourceRef; store: JournalStore } | null {
    if (o.kind === "local") return { source: localSource(o.handle), ref: { kind: "local", handle: o.handle, name: o.name }, store: journalAvailable() ? idbJournal() : demoJournal() };
    if (o.kind === "demo") return { source: localSource(o.root), ref: { kind: "demo", name: o.name }, store: demoJournal() };
    if (o.kind === "drey") return { source: dreySource(o.bucket, o.prefix, o.name), ref: { kind: "drey", bucket: o.bucket, prefix: o.prefix, name: o.name }, store: idbJournal() };
    return null;
  }

  const execute = useCallback(
    async (mode: "apply" | "undo", runId: string, setup: { source: Source; store: JournalStore }) => {
      stopRef.current = false;
      setError(null);
      setPhase(mode === "apply" ? "applying" : "undoing");
      const label = mode === "apply" ? "Organising" : "Putting files back";
      report({ label, done: 0, total: 0 });
      try {
        const fn = mode === "apply" ? applyRun : undoRun;
        const s = await fn(setup.store, setup.source, runId, { onProgress: (done, total) => report({ label, done, total }), stop: () => stopRef.current });
        setSummary(s);
        const rec = await setup.store.getRun(runId);
        setRun(rec?.run ?? null);
        setResume(null);
        setPhase(mode === "apply" ? "applied" : "undone");
      } catch (e) {
        setError(e instanceof Error && e.message ? e.message : "Something went wrong. Nothing else was changed.");
        setPhase("ready");
      } finally {
        report(null);
      }
    },
    [report],
  );

  const apply = useCallback(async () => {
    if (!origin || !plan.ops.length || reads) return;
    if (origin.kind === "local" && !(await canWrite(origin.handle, true).catch(() => false))) {
      setError(`Drey needs permission to edit “${origin.name}”. Choose Allow when the browser asks, then try again.`);
      return;
    }
    const setup = sourceFor(origin);
    if (!setup) return;
    const rec = await startRun(setup.store, setup.ref, plan.ops);
    setRun(rec);
    await execute("apply", rec.id, setup);
  }, [origin, plan.ops, execute]);

  const undo = useCallback(async () => {
    if (!origin || !run) return;
    const setup = sourceFor(origin);
    if (!setup) return;
    if (origin.kind === "local" && !(await canWrite(origin.handle, true).catch(() => false))) {
      setError(`Drey needs permission to edit “${origin.name}” to put files back. Choose Allow when the browser asks.`);
      return;
    }
    await execute("undo", run.id, setup);
  }, [origin, run, execute]);

  const finish = useCallback(async () => {
    if (!origin || !run) return;
    const setup = sourceFor(origin);
    if (!setup) return;
    if (origin.kind === "local" && !(await canWrite(origin.handle, true).catch(() => false))) {
      setError(`Drey needs permission to edit “${origin.name}”. Choose Allow when the browser asks.`);
      return;
    }
    await execute(phase === "undone" ? "undo" : "apply", run.id, setup);
  }, [origin, run, phase, execute]);

  const continueRun = useCallback(
    async (mode: "apply" | "undo") => {
      const r = resume;
      if (!r) return;
      const store = idbJournal();
      let o: Origin | null = null;
      if (r.source.kind === "local" && r.source.handle) {
        const handle = r.source.handle as DirLike;
        if (!(await canWrite(handle, true).catch(() => false))) {
          setError(`Drey needs permission to edit “${r.source.name}”. Choose Allow when the browser asks.`);
          return;
        }
        o = { kind: "local", handle, name: r.source.name };
      } else if (r.source.kind === "drey") {
        o = { kind: "drey", bucket: r.source.bucket, prefix: r.source.prefix, name: r.source.name };
      }
      if (!o) return;
      const setup = sourceFor(o);
      if (!setup) return;
      setOrigin(o);
      setRun(r);
      await execute(mode, r.id, { source: setup.source, store });
    },
    [resume, execute],
  );

  const dismissResume = useCallback(() => {
    if (resume) localStorage.setItem(DISMISSED, resume.id);
    setResume(null);
  }, [resume]);

  const stop = useCallback(() => {
    stopRef.current = true;
  }, []);

  const reset = useCallback(() => {
    generation.current++;
    reader.current?.dispose();
    reader.current = null;
    setOrigin(null);
    setFiles([]);
    setTiles([]);
    setSummary(null);
    setRun(null);
    setError(null);
    setPhase("start");
  }, []);

  return {
    phase,
    origin,
    files,
    scanNote,
    recursive,
    pack,
    recipeId,
    copyInstead,
    plan,
    busy,
    reading: reads > 0,
    error,
    summary,
    run,
    resume,
    tiles,
    facts: factsVersion,
    canApply: !!origin && origin.kind !== "readonly",
    setError,
    chooseFolder,
    dropFolder,
    tryDemo,
    openCloud,
    changeRecursive,
    rescan,
    pickRecipe,
    setRules,
    loadPack,
    setCopyInstead,
    apply,
    undo,
    finish,
    stop,
    continueRun,
    dismissResume,
    reset,
  };
}

export type Organiser = ReturnType<typeof useOrganiser>;
