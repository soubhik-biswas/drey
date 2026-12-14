"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { facetsNeeded } from "@/lib/organise/engine";
import { canWrite, localSource, type DirLike } from "@/lib/organise/local-source";
import { memoryJournal } from "@/lib/organise/journal-memory";
import { makePlan } from "@/lib/organise/planner";
import { addDescribed, type Described } from "@/lib/organise/rows";
import { applyRun, retryFailed, startRun, undoRun, type Failure, type JournalOp, type JournalStore, type RunRecord, type RunSummary, type Source, type SourceRef } from "@/lib/organise/runner";
import { folderStats, pickTiles, planCounts, stageModel, type FolderStats, type Mode } from "@/lib/organise/summary";
import { clonePack, recipeById } from "@/lib/organise/templates";
import type { Facet, FileFacts, Rule } from "@/lib/organise/types";
import { dreySource, scanCloud } from "@/client/organise/drey-source";
import { FactsReader, type Thumb } from "@/client/organise/facts-reader";
import { idbJournal, journalAvailable } from "@/client/organise/journal-idb";
import { SAMPLE_COUNT, SAMPLE_NAME, makeSample, openSample } from "@/client/organise/sample";
import { fileOpener, startScan, type Scan } from "@/client/organise/scan";
import type { Tile } from "@/client/organise/stage";
import { warmWorkers } from "@/client/organise/workers";

export type Phase = "start" | "reading" | "plan" | "applying" | "undoing" | "done" | "undone" | "error";

// access: permission went away part way. failed: some files could not be moved. resume: the tab closed mid-move and the files are back.
// locked: an interrupted run is waiting for permission to put files back. empty: nothing to sort.
export type Trouble = "access" | "failed" | "resume" | "locked" | "empty";

export type Origin =
  | { kind: "local"; root: DirLike; name: string }
  | { kind: "sample"; root: DirLike; name: string; durable: boolean }
  | { kind: "drey"; bucket: number; prefix: string; name: string };

export type Reading = { making: boolean; n: number; total: number; frac: number; files: number; photos: number; videos: number };
export type Work = { kind: "apply" | "undo"; done: number; total: number };
export type Outcome = { moved: number; folders: number; foldersMade: number; renamed: number; duplicates: number; ms: number; failed: Failure[] };
export type Undone = { back: number; foldersRemoved: number; kept: Failure[] };
export type ThumbListener = (index: number, thumb: Thumb | null) => void;

type After = "plan" | "resume" | "undone";
type Tiles = { ids: string[]; looks: Tile[] };

const WEEK = 7 * 86_400_000;
const NO_READING: Reading = { making: false, n: 0, total: 0, frac: 0, files: 0, photos: 0, videos: 0 };
const NO_TILES: Tiles = { ids: [], looks: [] };
const ALL_FACETS: Facet[] = ["exif", "tone", "duplicates", "similar", "sharpness", "duration", "dimensions"];

let memoryStore: JournalStore | null = null;
let ruleSerial = 0;
const makeRuleId = () => `said-${Date.now().toString(36)}-${ruleSerial++}`;

function lookOf(f: FileFacts): Tile["look"] {
  if (f.kind === "image" || f.kind === "raw") return "photo";
  if (f.kind === "video") return "video";
  if (f.kind === "document" || f.kind === "spreadsheet" || f.kind === "presentation") return "doc";
  return "other";
}

function setupFor(o: Origin): { source: Source; ref: SourceRef; store: JournalStore } {
  if (o.kind === "drey") return { source: dreySource(o.bucket, o.prefix, o.name), ref: { kind: "drey", bucket: o.bucket, prefix: o.prefix, name: o.name }, store: idbJournal() };
  const durable = (o.kind === "local" || o.durable) && journalAvailable();
  return {
    source: localSource(o.root, o.name),
    ref: o.kind === "local" ? { kind: "local", handle: o.root, name: o.name } : { kind: "sample", name: o.name },
    store: durable ? idbJournal() : (memoryStore ??= memoryJournal()),
  };
}

async function originOf(source: SourceRef): Promise<Origin | null> {
  if (source.kind === "drey") return { kind: "drey", bucket: source.bucket, prefix: source.prefix, name: source.name };
  if (source.kind === "local") return source.handle ? { kind: "local", root: source.handle as DirLike, name: source.name } : null;
  const root = await openSample();
  return root ? { kind: "sample", root, name: source.name, durable: true } : null;
}

const reasonOf = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

export function useOrganiser() {
  const [phase, setPhase] = useState<Phase>("start");
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const [origin, setOrigin] = useState<Origin | null>(null);
  const [files, setFiles] = useState<FileFacts[]>([]);
  const [dirs, setDirs] = useState<string[][]>([]);
  const [tiles, setTiles] = useState<Tiles>(NO_TILES);
  const [rules, setRuleList] = useState<Rule[]>(() => clonePack(recipeById("downloads")!.pack).rules);
  const [recipeId, setRecipeId] = useState("downloads");
  const [mode, setMode] = useState<Mode>("move");
  const [version, setVersion] = useState(0);
  const [reading, setReading] = useState<Reading>(NO_READING);
  const [work, setWork] = useState<Work>({ kind: "apply", done: 0, total: 0 });
  const [busy, setBusy] = useState(0);
  const [run, setRun] = useState<RunRecord | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [undone, setUndone] = useState<Undone | null>(null);
  const [restored, setRestored] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [previous, setPrevious] = useState<RunRecord | null>(null);
  const [canPick, setCanPick] = useState(true);

  const generation = useRef(0);
  const scan = useRef<Scan | null>(null);
  const reader = useRef<FactsReader | null>(null);
  const facetsDone = useRef(new Set<Facet>());
  const planTime = useRef(0);
  const rulesNow = useRef(rules);
  const filesNow = useRef(files);
  const after = useRef<After>("plan");
  const thumbs = useRef({ list: [] as (Thumb | null | undefined)[], listeners: new Set<ThumbListener>() });
  const pending = useRef<{ reading?: Reading; work?: Work }>({});
  const frame = useRef(0);
  rulesNow.current = rules;
  filesNow.current = files;

  // Progress arrives far faster than the screen needs it: keep the latest and paint once a frame.
  const flush = useCallback(() => {
    frame.current = 0;
    const p = pending.current;
    pending.current = {};
    if (p.reading) setReading(p.reading);
    if (p.work) setWork(p.work);
  }, []);
  const report = useCallback(
    (p: { reading?: Reading; work?: Work }) => {
      Object.assign(pending.current, p);
      frame.current ||= requestAnimationFrame(flush);
    },
    [flush],
  );

  const plan = useMemo(
    () => makePlan(files, rules, { now: planTime.current, copyInstead: mode === "copy", existingDirs: dirs }),
    // version stands for facts filled in place as they arrive.
    [files, rules, mode, dirs, version],
  );
  const counts = useMemo(() => planCounts(plan, files.length), [plan, files.length]);
  const model = useMemo(() => stageModel(plan, tiles.ids, files.length, rules.map((r) => r.id)), [plan, tiles, files.length, rules]);
  const stats: FolderStats = useMemo(
    () => (phase === "reading" ? { files: reading.files, photos: reading.photos, videos: reading.videos, duplicates: 0, inDuplicates: 0 } : folderStats(files)),
    [phase, reading, files, version],
  );

  const watchThumbs = useCallback((fn: ThumbListener) => {
    const t = thumbs.current;
    t.list.forEach((thumb, i) => thumb !== undefined && fn(i, thumb));
    t.listeners.add(fn);
    return () => void t.listeners.delete(fn);
  }, []);

  const stopReading = useCallback(() => {
    generation.current++;
    scan.current?.cancel();
    scan.current = null;
    reader.current?.dispose();
    reader.current = null;
    thumbs.current.list = [];
  }, []);

  const toStart = useCallback(
    (why: string | null) => {
      stopReading();
      setOrigin(null);
      setFiles([]);
      setTiles(NO_TILES);
      setTrouble(null);
      setOutcome(null);
      setUndone(null);
      setRun(null);
      setBusy(0);
      setMessage(why);
      setPhase("start");
    },
    [stopReading],
  );

  const load = useCallback(
    async (next: Origin, then: After = "plan") => {
      stopReading();
      const gen = generation.current;
      const live = () => gen === generation.current;
      facetsDone.current = new Set();
      planTime.current = Date.now();
      after.current = then;
      setOrigin(next);
      setTrouble(null);
      setMessage(null);
      setFiles([]);
      setDirs([]);
      setTiles(NO_TILES);
      setBusy(0);
      setReading(NO_READING);
      setPhase("reading");
      let frac = 0;
      const progress = (r: Omit<Reading, "making" | "n" | "frac">, part: number) => {
        frac = Math.max(frac, part);
        report({ reading: { ...r, making: false, frac, n: Math.floor(frac * r.total) } });
      };
      try {
        let found: FileFacts[];
        let foundDirs: string[][];
        if (next.kind === "drey") {
          const r = await scanCloud(next.bucket, next.prefix, false);
          found = r.files;
          foundDirs = r.dirs;
        } else {
          const s = startScan(next.root, false, (p) => live() && progress({ total: p.listed, files: p.read, photos: p.photos, videos: p.videos }, p.read / Math.max(1, p.listed + p.photos + p.videos)));
          scan.current = s;
          const r = await s.result;
          found = r.files;
          foundDirs = r.dirs;
        }
        if (!live()) return;
        if (!found.length) {
          setTrouble("empty");
          setPhase("error");
          return;
        }
        const shown = pickTiles(found);
        const ids = shown.map((f) => f.id);
        const total = found.length;
        const seen = folderStats(found);
        thumbs.current.list = new Array(ids.length).fill(undefined);
        setFiles(found);
        setDirs(foundDirs);
        setTiles({ ids, looks: shown.map((f, i) => ({ look: lookOf(f), seed: 1000 + i * 7919 })) });
        const emit: ThumbListener = (i, thumb) => {
          thumbs.current.list[i] = thumb;
          for (const fn of thumbs.current.listeners) fn(i, thumb);
        };
        if (next.kind === "drey") {
          for (const f of ALL_FACETS) facetsDone.current.add(f);
          ids.forEach((_, i) => emit(i, null));
        } else {
          const r = new FactsReader(fileOpener(next.root));
          reader.current = r;
          const need = new Set<Facet>(["exif", "duplicates", ...facetsNeeded(rulesNow.current)]);
          const index = new Map(ids.map((id, i) => [id, i]));
          await r.read(found, need, {
            thumbIds: new Set(ids),
            stop: () => !live(),
            onThumb: (id, thumb) => live() && emit(index.get(id)!, thumb),
            onProgress: (done, jobs) => live() && progress({ total, files: total, photos: seen.photos, videos: seen.videos }, (total + done) / (total + jobs)),
          });
          if (!live()) return;
          for (const f of need) facetsDone.current.add(f);
        }
        if (frame.current) cancelAnimationFrame(frame.current);
        frame.current = 0;
        pending.current = {};
        setReading({ making: false, n: total, total, frac: 1, files: total, photos: seen.photos, videos: seen.videos });
        setVersion((v) => v + 1);
        if (then === "resume") setTrouble("resume");
        setPhase(then === "resume" ? "error" : then);
      } catch (e) {
        if (live()) toStart(reasonOf(e, "That folder couldn't be read. Try again, or pick a folder inside your home folder."));
      }
    },
    [report, stopReading, toStart],
  );

  // Rules that need facts nobody has read yet (colours, sizes in pixels) read them as soon as they are switched on.
  useEffect(() => {
    const r = reader.current;
    if (phase !== "plan" || !r) return;
    const need = new Set([...facetsNeeded(rules)].filter((f) => !facetsDone.current.has(f)));
    if (!need.size) return;
    for (const f of need) facetsDone.current.add(f);
    const gen = generation.current;
    setBusy((n) => n + 1);
    r.read(filesNow.current, need, { stop: () => gen !== generation.current })
      .then(() => gen === generation.current && setVersion((v) => v + 1))
      .finally(() => gen === generation.current && setBusy((n) => Math.max(0, n - 1)));
  }, [rules, phase]);

  const pickRecipe = useCallback((id: string) => {
    const r = recipeById(id);
    if (!r) return;
    setRecipeId(id);
    setRuleList(clonePack(r.pack).rules);
  }, []);

  const setRules = useCallback((next: Rule[]) => setRuleList(next), []);

  const describe = useCallback((text: string): Described => {
    const result = addDescribed(rulesNow.current, text, makeRuleId);
    if (result.ok) setRuleList(result.rules);
    return result;
  }, []);

  const choose = useCallback(async () => {
    const picker = (window as unknown as { showDirectoryPicker?: (o: object) => Promise<DirLike> }).showDirectoryPicker;
    if (!picker) return;
    setMessage(null);
    try {
      const root = await picker({ mode: "readwrite", id: "drey-organise" });
      pickRecipe("downloads");
      await load({ kind: "local", root, name: root.name });
    } catch (e) {
      if ((e as { name?: string }).name !== "AbortError") setMessage("That folder couldn't be opened. Try again, or pick a folder inside your home folder.");
    }
  }, [load, pickRecipe]);

  const sample = useCallback(async () => {
    stopReading();
    const gen = generation.current;
    pickRecipe("photos");
    setMessage(null);
    setTrouble(null);
    setOrigin(null);
    setFiles([]);
    setTiles(NO_TILES);
    setReading({ ...NO_READING, making: true, total: SAMPLE_COUNT });
    setPhase("reading");
    try {
      const made = await makeSample((n, total) => gen === generation.current && report({ reading: { ...NO_READING, making: true, n, total, frac: (n / total) * 0.2 } }));
      if (gen !== generation.current) return;
      await load({ kind: "sample", root: made.root, name: SAMPLE_NAME, durable: made.durable });
    } catch {
      if (gen === generation.current) toStart("The sample photos couldn't be made in this browser.");
    }
  }, [load, pickRecipe, report, stopReading, toStart]);

  const openCloud = useCallback(
    (bucket: number, prefix: string, name: string) => {
      pickRecipe("downloads");
      return load({ kind: "drey", bucket, prefix, name });
    },
    [load, pickRecipe],
  );

  const execute = useCallback(
    async (kind: "apply" | "undo", id: string, o: Origin, earlier = 0) => {
      const setup = setupFor(o);
      setTrouble(null);
      setMessage(null);
      setWork((w) => ({ kind, done: w.kind === kind ? w.done : 0, total: w.total }));
      setPhase(kind === "apply" ? "applying" : "undoing");
      try {
        const s: RunSummary = await (kind === "apply" ? applyRun : undoRun)(setup.store, setup.source, id, { onProgress: (done, total) => report({ work: { kind, done, total } }) });
        const rec = await setup.store.getRun(id);
        const ops: JournalOp[] = rec?.ops ?? [];
        if (frame.current) cancelAnimationFrame(frame.current);
        frame.current = 0;
        pending.current = {};
        setRun(rec?.run ?? null);
        setWork({ kind, done: s.done, total: ops.length });
        if (kind === "undo") {
          setUndone({ back: s.done, foldersRemoved: s.foldersRemoved, kept: s.failed });
          setPrevious(null);
          setTrouble(s.stopped ? "access" : null);
          setPhase(s.stopped ? "error" : "undone");
          return;
        }
        const copies = new Set(filesNow.current.filter((f) => f.duplicateOf).map((f) => f.id));
        const finished = ops.filter((op) => op.status === "done");
        setOutcome({
          moved: s.done,
          folders: new Set(finished.map((op) => op.to?.dir.join("/"))).size,
          foldersMade: rec?.run.createdDirs.length ?? s.foldersMade,
          renamed: s.renamed,
          duplicates: finished.filter((op) => copies.has(op.fileId)).length,
          ms: earlier + s.ms,
          failed: s.failed,
        });
        if (rec && o.kind !== "sample") setPrevious(rec.run);
        setTrouble(s.stopped ? "access" : s.failed.length ? "failed" : null);
        setPhase(s.stopped || s.failed.length ? "error" : "done");
      } catch (e) {
        setMessage(reasonOf(e, "Something went wrong. Nothing else was changed."));
        setPhase(kind === "apply" ? "plan" : "done");
      }
    },
    [report],
  );

  const apply = useCallback(async () => {
    if (!origin || busy || !counts.moved) return;
    const ops = plan.ops.filter((op) => op.kind === "move" || op.kind === "copy");
    const setup = setupFor(origin);
    try {
      const rec = await startRun(setup.store, setup.ref, ops, undefined, { rules, copy: mode === "copy" });
      setRun(rec);
      setOutcome(null);
      setWork({ kind: "apply", done: 0, total: ops.length });
      await execute("apply", rec.id, origin);
    } catch (e) {
      setMessage(reasonOf(e, "The plan couldn't be saved, so nothing was moved."));
    }
  }, [origin, busy, counts.moved, plan.ops, rules, mode, execute]);

  const undo = useCallback(async () => {
    if (origin && run) await execute("undo", run.id, origin);
  }, [origin, run, execute]);

  const retry = useCallback(async () => {
    if (!origin || !run) return;
    await retryFailed(setupFor(origin).store, run.id);
    await execute("apply", run.id, origin, outcome?.ms ?? 0);
  }, [origin, run, outcome, execute]);

  // Finishes putting files back for a run the journal still holds, then reads the folder again.
  const restore = useCallback(
    async (r: RunRecord, o: Origin, then: After) => {
      const setup = setupFor(o);
      setRun(r);
      setOrigin(o);
      setTrouble(null);
      setMessage(null);
      setWork({ kind: "undo", done: 0, total: r.total });
      setPhase("undoing");
      try {
        const s = await undoRun(setup.store, setup.source, r.id, { onProgress: (done, total) => report({ work: { kind: "undo", done, total } }) });
        if (s.stopped) {
          setTrouble("locked");
          setPhase("error");
          return;
        }
        setRestored(s.done);
        setUndone({ back: s.done, foldersRemoved: s.foldersRemoved, kept: s.failed });
        setPrevious(null);
        await load(o, then);
      } catch (e) {
        toStart(reasonOf(e, "The files couldn't be put back. They are still where the move left them."));
      }
    },
    [load, report, toStart],
  );

  const adopt = useCallback((r: RunRecord) => {
    if (!r.intent) return;
    setRuleList(r.intent.rules);
    setMode(r.intent.copy ? "copy" : "move");
  }, []);

  // Looks in the journal for a run the last visit left unfinished. Returns true when it took over the screen.
  const recover = useCallback(async (): Promise<boolean> => {
    if (!journalAvailable()) return false;
    try {
      const store = idbJournal();
      const r = await store.latest();
      if (!r) return false;
      const o = await originOf(r.source);
      if (r.state === "applied") {
        if (o && o.kind !== "sample" && Date.now() - (r.finished ?? r.created) < WEEK) setPrevious(r);
        return false;
      }
      if (r.state === "undone") return false;
      if (!o) {
        await store.remove(r.id);
        return false;
      }
      adopt(r);
      const then: After = r.state === "undoing" ? "undone" : "resume";
      if (o.kind === "local" && !(await canWrite(o.root, false).catch(() => false))) {
        after.current = then;
        setRun(r);
        setOrigin(o);
        setTrouble("locked");
        setPhase("error");
        return true;
      }
      void restore(r, o, then);
      return true;
    } catch {
      return false;
    }
  }, [adopt, restore]);

  const allow = useCallback(async () => {
    if (!origin || !run) return;
    if (origin.kind === "local" && !(await canWrite(origin.root, true).catch(() => false))) return;
    if (trouble === "locked") await restore(run, origin, after.current);
    else await execute(work.kind, run.id, origin, outcome?.ms ?? 0);
  }, [origin, run, trouble, work.kind, outcome, restore, execute]);

  // Keeps what was done so far. The run is closed, so the next visit does not roll it back.
  const stopHere = useCallback(async () => {
    if (!origin || !run) return;
    if (work.kind === "apply") await setupFor(origin).store.updateRun(run.id, { state: "applied", finished: Date.now(), stopped: undefined }).catch(() => {});
    setTrouble(null);
    setPhase(work.kind === "apply" ? "done" : "undone");
  }, [origin, run, work.kind]);

  const leaveFailed = useCallback(() => {
    setTrouble(null);
    setPhase("done");
  }, []);

  const leaveAsItWas = useCallback(() => {
    setTrouble(null);
    setPhase("plan");
  }, []);

  const undoPrevious = useCallback(async () => {
    const r = previous;
    if (!r) return;
    const o = await originOf(r.source);
    if (!o) return setPrevious(null);
    if (o.kind === "local" && !(await canWrite(o.root, true).catch(() => false))) {
      setMessage(`Drey needs permission to edit “${o.name}” to put the files back. Choose Allow when the browser asks.`);
      return;
    }
    adopt(r);
    await restore(r, o, "undone");
  }, [previous, adopt, restore]);

  const rescan = useCallback(() => origin && load(origin), [origin, load]);
  const home = useCallback(() => toStart(null), [toStart]);

  useEffect(() => {
    setCanPick(typeof (window as { showDirectoryPicker?: unknown }).showDirectoryPicker === "function");
    warmWorkers();
    return () => {
      generation.current++;
      scan.current?.cancel();
      reader.current?.dispose();
      if (frame.current) cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, []);

  return {
    phase,
    trouble,
    origin,
    folderName: origin?.name ?? (reading.making ? SAMPLE_NAME : ""),
    total: files.length,
    stats,
    reading,
    work,
    rules,
    recipeId,
    mode,
    counts,
    model,
    tiles: tiles.looks,
    busy: busy > 0,
    run,
    outcome,
    undone,
    restored,
    message,
    previous,
    canPick,
    watchThumbs,
    choose,
    sample,
    openCloud,
    recover,
    home,
    rescan,
    pickRecipe,
    setRules,
    describe,
    setMode,
    apply,
    undo,
    retry,
    allow,
    stopHere,
    leaveFailed,
    leaveAsItWas,
    undoPrevious,
  };
}

export type Organiser = ReturnType<typeof useOrganiser>;
