import { describe, expect, it } from "vitest";
import { memoryFolder, type MemDir } from "@/lib/organise/memory-dir";
import { localSource } from "@/lib/organise/local-source";
import { memoryJournal } from "@/lib/organise/journal-memory";
import { scanFolder } from "@/lib/organise/scan";
import { makePlan, pathKey } from "@/lib/organise/planner";
import { applyRun, startRun, undoRun, type JournalStore } from "@/lib/organise/runner";
import { RECIPES } from "@/lib/organise/templates";
import type { Rule } from "@/lib/organise/types";

const NOW = new Date(2026, 11, 12).getTime();

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAMES = ["IMG_0001.jpg", "img_0001.JPG", "photo.png", "Screenshot 2026-01-02.png", "clip.mov", "report.pdf", "invoice 12.pdf", "notes.txt", "setup.dmg", "archive.zip", "写真.heic", "Ünïcödé.docx", "budget.xlsx", "song.mp3", "deck.key", "raw.NEF", "README", "photo (1).png", "Photos", "draft.md"];
const DIRS = ["", "", "", "Trip", "Trip/Day 1", "Photos", "photos/2024", "Old"];

function randomTree(r: () => number, opts: Parameters<typeof memoryFolder>[1] = {}) {
  const root = memoryFolder("root", opts);
  const n = 3 + Math.floor(r() * 30);
  const used = new Set<string>();
  for (let i = 0; i < n; i++) {
    const dir = DIRS[Math.floor(r() * DIRS.length)];
    const name = NAMES[Math.floor(r() * NAMES.length)];
    const path = (dir ? dir + "/" : "") + name;
    const key = opts.caseInsensitive ? path.toLowerCase() : path;
    if ([...used].some((u) => u.startsWith(key + "/") || key.startsWith(u + "/")) || used.has(key)) continue;
    used.add(key);
    try {
      root.add(path, 1 + Math.floor(r() * 50), new Date(2020 + Math.floor(r() * 6), Math.floor(r() * 12), 1 + Math.floor(r() * 27)).getTime());
    } catch {
      used.delete(key);
    }
  }
  if (r() < 0.3) root.getDirectoryHandle("Empty", { create: true });
  return root;
}

function randomRules(r: () => number): Rule[] {
  const base = RECIPES[Math.floor(r() * RECIPES.length)].pack.rules.map((x) => structuredClone(x));
  if (r() < 0.4) base.unshift({ id: "rn", name: "Rename", enabled: true, match: "all", when: [{ field: "kind", op: "is", value: ["document"] }], then: { type: "rename", rename: "{year} {name}" } });
  if (r() < 0.3) base.unshift({ id: "cp", name: "Copy", enabled: true, match: "all", when: [{ field: "kind", op: "is", value: ["image"] }], then: { type: "copy", to: "Backup/{year}" } });
  if (r() < 0.3) base.unshift({ id: "clash", name: "Into a file", enabled: true, match: "all", when: [{ field: "kind", op: "is", value: ["audio"] }], then: { type: "move", to: "README/x" } });
  return base;
}

async function planFor(root: MemDir, rules: Rule[], copyInstead = false, recursive = true) {
  const scan = await scanFolder(root, { recursive });
  return { scan, plan: makePlan(scan.files, rules, { now: NOW, copyInstead, existingDirs: scan.dirs }) };
}

async function run(root: MemDir, rules: Rule[], store: JournalStore = memoryJournal(), copyInstead = false) {
  const { plan } = await planFor(root, rules, copyInstead);
  const rec = await startRun(store, { kind: "sample", name: "root" }, plan.ops);
  const summary = await applyRun(store, localSource(root), rec.id);
  return { plan, summary, id: rec.id, store };
}

const files = (snap: Map<string, number>) => [...snap].filter(([, s]) => s >= 0);

describe("planner properties", () => {
  it("never targets an existing path, never targets one path twice, and stays inside the folder", async () => {
    for (let seed = 1; seed <= 120; seed++) {
      const r = rng(seed);
      const root = randomTree(r, { caseInsensitive: r() < 0.5 });
      const { scan, plan } = await planFor(root, randomRules(r), r() < 0.3, r() < 0.7);
      const existing = new Set([...scan.files.map((f) => pathKey(f.dir, f.name)), ...scan.dirs.map((d) => pathKey(d))]);
      const targets = new Set<string>();
      for (const op of plan.ops) {
        if (!op.to) continue;
        const key = pathKey(op.to.dir, op.to.name);
        expect(existing.has(key), `seed ${seed}: ${key} exists`).toBe(false);
        expect(targets.has(key), `seed ${seed}: ${key} twice`).toBe(false);
        targets.add(key);
        for (const seg of [...op.to.dir, op.to.name]) {
          expect(seg === "" || seg === "." || seg === ".." || /[\\/]/.test(seg), `seed ${seed}: bad segment ${seg}`).toBe(false);
        }
      }
      expect(plan.ops.length + plan.blocked.length + plan.unmatched + plan.alreadyInPlace).toBe(scan.files.length);
    }
  });

  // Needs native moves: a copy-then-remove move gets a new change date, which date rules then see.
  it("is idempotent: planning again after applying changes nothing", async () => {
    for (let seed = 200; seed <= 240; seed++) {
      const r = rng(seed);
      const root = randomTree(r, { nativeMove: true });
      const rules = RECIPES[seed % RECIPES.length].pack.rules.filter((x) => x.then.type === "move" && !x.when.some((c) => c.field === "duplicate"));
      const first = await run(root, rules);
      // A file blocking a folder may itself move away, which rightly unblocks the folder next time.
      if (first.plan.blocked.length) continue;
      const { plan } = await planFor(root, rules);
      expect(plan.ops.filter((o) => o.kind !== "flag"), `seed ${seed}`).toEqual([]);
    }
  });
});

describe("runner", () => {
  it("apply then undo puts every tree back exactly, with native and fallback moves", async () => {
    for (let seed = 300; seed <= 380; seed++) {
      const r = rng(seed);
      const root = randomTree(r, { caseInsensitive: r() < 0.5, nativeMove: r() < 0.5 });
      const before = root.snapshot();
      const { summary, plan, id, store } = await run(root, randomRules(r), memoryJournal(), r() < 0.3);
      expect(summary.failed, `seed ${seed}`).toEqual([]);
      const after = root.snapshot();
      const copies = plan.ops.filter((o) => o.kind === "copy").length;
      expect(files(after).length, `seed ${seed}`).toBe(files(before).length + copies);
      expect(files(after).map(([, s]) => s).reduce((a, b) => a + b, 0)).toBe(
        files(before).map(([, s]) => s).reduce((a, b) => a + b, 0) + plan.ops.filter((o) => o.kind === "copy").reduce((a, o) => a + o.size, 0),
      );
      const undo = await undoRun(store, localSource(root), id);
      expect(undo.failed, `seed ${seed}`).toEqual([]);
      expect(root.snapshot(), `seed ${seed}`).toEqual(before);
    }
  });

  it("finishes a run that was cut off at any point, with the same result as an uninterrupted one", async () => {
    for (let seed = 400; seed <= 460; seed++) {
      const r = rng(seed);
      const nativeMove = r() < 0.5;
      const rules = randomRules(r);
      const clean = randomTree(rng(seed * 7), { nativeMove });
      await run(clean, rules);
      let writes = 0;
      const cutAt = 1 + Math.floor(r() * 12);
      let cut = false;
      const root = randomTree(rng(seed * 7), {
        nativeMove,
        fault: (op) => {
          if (cut || !["write", "remove", "move"].includes(op)) return null;
          if (++writes >= cutAt) {
            cut = true;
            return new DOMException("revoked", "NotAllowedError");
          }
          return null;
        },
      });
      const before = root.snapshot();
      const store = memoryJournal();
      const { plan } = await planFor(root, rules);
      const rec = await startRun(store, { kind: "sample", name: "root" }, plan.ops);
      const first = await applyRun(store, localSource(root), rec.id);
      if (cut) expect(first.stopped, `seed ${seed}`).toMatch(/Permission/);
      cut = true;
      const second = await applyRun(store, localSource(root), rec.id);
      expect(second.stopped, `seed ${seed}`).toBeNull();
      expect(second.failed, `seed ${seed}`).toEqual([]);
      expect(root.snapshot(), `seed ${seed}`).toEqual(clean.snapshot());
      await undoRun(store, localSource(root), rec.id);
      expect(root.snapshot(), `seed ${seed}`).toEqual(before);
    }
  });

  it("settles a move that copied but never removed the original", async () => {
    const root = memoryFolder("root").add("a.jpg", 10);
    const store = memoryJournal();
    const rules: Rule[] = [{ id: "p", name: "P", enabled: true, match: "all", when: [], then: { type: "move", to: "Photos" } }];
    const { plan } = await planFor(root, rules);
    const rec = await startRun(store, { kind: "sample", name: "root" }, plan.ops);
    root.add("Photos/a.jpg", 10);
    const op = (await store.getRun(rec.id))!.ops[0];
    await store.updateOp(rec.id, { ...op, status: "doing" });
    const s = await applyRun(store, localSource(root), rec.id);
    expect(s.failed).toEqual([]);
    expect([...root.snapshot().keys()]).toEqual(["Photos/", "Photos/a.jpg"]);
  });

  it("never overwrites a file that appears after planning", async () => {
    const root = memoryFolder("root").add("a.jpg", 10);
    const store = memoryJournal();
    const rules: Rule[] = [{ id: "p", name: "P", enabled: true, match: "all", when: [], then: { type: "move", to: "Photos" } }];
    const { plan } = await planFor(root, rules);
    const rec = await startRun(store, { kind: "sample", name: "root" }, plan.ops);
    root.add("Photos/a.jpg", 99);
    await applyRun(store, localSource(root), rec.id);
    expect(root.snapshot()).toEqual(new Map([["Photos/", -1], ["Photos/a.jpg", 99], ["Photos/a (1).jpg", 10]]));
    await undoRun(store, localSource(root), rec.id);
    expect(root.snapshot()).toEqual(new Map([["Photos/", -1], ["Photos/a.jpg", 99], ["a.jpg", 10]]));
  });

  it("keeps an edited copy on undo and says why", async () => {
    const root = memoryFolder("root").add("a.jpg", 10);
    const store = memoryJournal();
    const rules: Rule[] = [{ id: "c", name: "C", enabled: true, match: "all", when: [], then: { type: "copy", to: "Backup" } }];
    const { id } = await run(root, rules, store);
    root.add("Backup/a.jpg", 25);
    const undo = await undoRun(store, localSource(root), id);
    expect(undo.failed).toEqual([{ name: "a.jpg", reason: "The copy was changed after it was made, so it was kept." }]);
    expect(root.snapshot().get("Backup/a.jpg")).toBe(25);
  });

  it("puts a file back under a new name when its old name was taken meanwhile", async () => {
    const root = memoryFolder("root").add("a.jpg", 10);
    const store = memoryJournal();
    const rules: Rule[] = [{ id: "p", name: "P", enabled: true, match: "all", when: [], then: { type: "move", to: "Photos" } }];
    const { id } = await run(root, rules, store);
    root.add("a.jpg", 5);
    await undoRun(store, localSource(root), id);
    expect(root.snapshot()).toEqual(new Map([["a.jpg", 5], ["a (1).jpg", 10]]));
  });

  it("reports a blocked folder and a vanished file, and carries on with the rest", async () => {
    const root = memoryFolder("root").add("song.mp3", 3).add("README", 1).add("b.pdf", 2).add("c.pdf", 2);
    const store = memoryJournal();
    const rules: Rule[] = [
      { id: "a", name: "A", enabled: true, match: "all", when: [{ field: "kind", op: "is", value: ["audio"] }], then: { type: "move", to: "README/x" } },
      { id: "d", name: "D", enabled: true, match: "all", when: [{ field: "kind", op: "is", value: ["document"] }], then: { type: "move", to: "Docs" } },
    ];
    const { plan } = await planFor(root, rules);
    expect(plan.blocked).toEqual([{ fileId: "song.mp3", ruleId: "a", name: "song.mp3", reason: "A file named “README” is where a folder needs to go." }]);
    const rec = await startRun(store, { kind: "sample", name: "root" }, plan.ops);
    await root.removeEntry("b.pdf");
    const s = await applyRun(store, localSource(root), rec.id);
    expect(s.failed).toEqual([{ name: "b.pdf", reason: "It isn't there any more." }]);
    expect(root.snapshot().get("Docs/c.pdf")).toBe(2);
  });

  it("stops when asked and resumes later", async () => {
    const root = memoryFolder("root");
    for (let i = 0; i < 40; i++) root.add(`f${i}.txt`, 1);
    const store = memoryJournal();
    const rules: Rule[] = [{ id: "t", name: "T", enabled: true, match: "all", when: [], then: { type: "move", to: "Text" } }];
    const { plan } = await planFor(root, rules);
    const rec = await startRun(store, { kind: "sample", name: "root" }, plan.ops);
    let n = 0;
    const s = await applyRun(store, localSource(root), rec.id, { stop: () => ++n > 10, concurrency: 1 });
    expect(s.stopped).toBe("Stopped.");
    expect((await store.latest())?.state).toBe("applying");
    const s2 = await applyRun(store, localSource(root), rec.id);
    expect(s2.done).toBe(40);
    expect((await store.latest())?.state).toBe("applied");
  });

  it("reports an empty folder it could not remove on undo", async () => {
    let deny = false;
    const root = memoryFolder("root", { fault: (op, name) => (deny && op === "remove" && name === "Text" ? new DOMException("no", "NotAllowedError") : null) }).add("a.txt", 1);
    const store = memoryJournal();
    const rules: Rule[] = [{ id: "t", name: "T", enabled: true, match: "all", when: [], then: { type: "copy", to: "Text" } }];
    const { id } = await run(root, rules, store);
    deny = true;
    const undo = await undoRun(store, localSource(root), id);
    expect(undo.failed).toEqual([{ name: "Text", reason: "This empty folder was left in place: permission to edit this folder was taken away." }]);
    expect(root.snapshot()).toEqual(new Map([["a.txt", 1], ["Text/", -1]]));
  });

  it("skips tags on a computer folder with a reason and flags without touching files", async () => {
    const root = memoryFolder("root").add("a.pdf", 1).add("b.jpg", 1);
    const rules: Rule[] = [
      { id: "t", name: "T", enabled: true, match: "all", when: [{ field: "kind", op: "is", value: ["document"] }], then: { type: "tag", tag: "Tax" } },
      { id: "f", name: "F", enabled: true, match: "all", when: [], then: { type: "flag" } },
    ];
    const before = root.snapshot();
    const { summary } = await run(root, rules);
    expect(summary.skipped).toEqual([{ name: "a.pdf", reason: "Tags are saved in Drey storage, not on this computer." }]);
    expect(summary.done).toBe(1);
    expect(root.snapshot()).toEqual(before);
  });

  it("scans subfolders on request, skipping hidden files and app bundles", async () => {
    const root = memoryFolder("root").add(".DS_Store", 1).add("a.jpg", 1).add("Sub/b.jpg", 1).add("Tool.app/Contents/x", 1).add(".git/HEAD", 1);
    const flat = await scanFolder(root, { recursive: false });
    expect(flat.files.map((f) => f.id)).toEqual(["a.jpg"]);
    const deep = await scanFolder(root, { recursive: true });
    expect(deep.files.map((f) => f.id)).toEqual(["Sub/b.jpg", "a.jpg"]);
    expect(deep.skipped).toBe(3);
  });

  it("handles ten thousand files inside the time budget", async () => {
    const root = memoryFolder("big");
    const kinds = ["jpg", "pdf", "mov", "zip", "txt", "png"];
    for (let i = 0; i < 10_000; i++) root.add(`file ${i}.${kinds[i % kinds.length]}`, 1, new Date(2018 + (i % 8), i % 12, 1).getTime());
    const t0 = performance.now();
    const scan = await scanFolder(root, { recursive: true });
    const plan = makePlan(scan.files, RECIPES.find((r) => r.id === "downloads")!.pack.rules, { now: NOW, existingDirs: scan.dirs });
    const store = memoryJournal();
    const rec = await startRun(store, { kind: "sample", name: "big" }, plan.ops);
    const s = await applyRun(store, localSource(root), rec.id, { concurrency: 8 });
    expect(plan.ops.length).toBeGreaterThan(8000);
    expect(s.done).toBe(plan.ops.length);
    expect(performance.now() - t0).toBeLessThan(30_000);
  }, 60_000);
});
