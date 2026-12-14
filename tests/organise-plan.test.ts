import { describe, expect, it } from "vitest";
import { hashCandidates, markDuplicates } from "@/lib/organise/duplicates";
import { extOf, kindOf, looksLikeScreenshot } from "@/lib/organise/facts";
import { memoryJournal } from "@/lib/organise/journal-memory";
import { localSource } from "@/lib/organise/local-source";
import { memoryFolder } from "@/lib/organise/memory-dir";
import { withNumber } from "@/lib/organise/pattern";
import { makePlan } from "@/lib/organise/planner";
import { addDescribed, destinationOf, reorder, withFolder } from "@/lib/organise/rows";
import { applyRun, retryFailed, startRun, undoRun } from "@/lib/organise/runner";
import { scanFolder } from "@/lib/organise/scan";
import { CARD_MAX, DUPLICATE_SPACE, TILE_MAX, confirmText, doneNote, folderStats, formatSpace, goLabel, pickTiles, planCounts, planSentence, seconds, stageModel, staySentence } from "@/lib/organise/summary";
import { BY_COLOUR, BY_MONTH, RECIPES, recipeById } from "@/lib/organise/templates";
import type { FileFacts, Rule, Tone } from "@/lib/organise/types";

const NOW = new Date(2026, 11, 12).getTime();

function file(name: string, extra: Partial<FileFacts> = {}): FileFacts {
  const f: FileFacts = { id: name, dir: [], name, ext: extOf(name), kind: kindOf(name), size: 1000, modified: new Date(2026, 6, 4).getTime(), ...extra };
  f.screenshot ??= looksLikeScreenshot(f);
  return f;
}

const rulesOf = (id: string) => structuredClone(recipeById(id)!.pack.rules);
const plan = (files: FileFacts[], rules: Rule[], copyInstead = false, existingDirs: string[][] = []) => makePlan(files, rules, { now: NOW, copyInstead, existingDirs });

let ids = 0;
const makeId = () => `d${++ids}`;

const photo = (name: string, tone: Tone, extra: Partial<FileFacts> = {}) => file(name, { tone, ...extra });

const mixed = () => [
  photo("IMG_1.jpg", "warm"),
  photo("IMG_2.jpg", "cool"),
  photo("IMG_3.jpg", "dark", { taken: new Date(2025, 1, 9).getTime() }),
  photo("IMG_3 copy.jpg", "dark", { duplicateOf: "IMG_3.jpg" }),
  file("Screenshot 2026-03-01 at 10.02.png"),
  file("clip.mov"),
  file("notes.pdf"),
  file("budget.xlsx"),
  file("setup.dmg"),
];

describe("recipes", () => {
  it("ships the eight recipes from the design, in its order", () => {
    expect(RECIPES.map((r) => r.name)).toEqual(["Downloads clean-up", "Photo clean-up", "Colour story", "By year and month", "Photographer", "Student", "Creator", "Freelancer"]);
  });
  it("every rule is switched on and moves files to one destination", () => {
    for (const r of RECIPES) for (const rule of r.pack.rules) expect(rule).toMatchObject({ enabled: true, then: { type: "move" } });
  });
  it("sends each kind of file to the folder the recipe names", () => {
    const p = plan(mixed(), rulesOf("downloads"));
    const to = Object.fromEntries(p.ops.map((o) => [o.from.name, o.to!.dir.join("/")]));
    expect(to).toEqual({
      "IMG_1.jpg": "Pictures",
      "IMG_2.jpg": "Pictures",
      "IMG_3.jpg": "Pictures",
      "IMG_3 copy.jpg": "Duplicates",
      "Screenshot 2026-03-01 at 10.02.png": "Screenshots",
      "clip.mov": "Videos",
      "notes.pdf": "Documents",
      "budget.xlsx": "Documents",
    });
    expect(p.unmatched).toBe(1);
  });
  it("makes a folder per colour, and leaves screenshots out of a photos rule", () => {
    const p = plan(mixed(), rulesOf("colour"));
    expect(p.folders.map((f) => f.path).sort()).toEqual(["Golden hour", "Night & moody", "Sky & sea"]);
    expect(p.ops.some((o) => o.from.name.startsWith("Screenshot"))).toBe(false);
  });
  it("makes a folder per month from the date taken, then the date changed", () => {
    const p = plan(mixed(), rulesOf("months"));
    expect(p.folders.map((f) => f.path).sort()).toEqual(["2025-02", "2026-07"]);
    expect(p.ops.find((o) => o.from.name === "IMG_3.jpg")!.to!.dir).toEqual(["2025-02"]);
  });
  it("first match wins, so order decides where a duplicate screenshot goes", () => {
    const twice = file("Screenshot 1.png", { duplicateOf: "Screenshot 0.png" });
    const rules = rulesOf("downloads");
    expect(plan([twice], rules).ops[0].to!.dir).toEqual(["Duplicates"]);
    const flipped = reorder(rules, 0, 2);
    expect(plan([twice], flipped).ops[0].to!.dir).toEqual(["Screenshots"]);
  });
  it("a rule switched off is skipped", () => {
    const rules = rulesOf("downloads");
    rules[1].enabled = false;
    expect(plan([file("notes.pdf")], rules).ops).toHaveLength(0);
  });
});

describe("rule rows", () => {
  it("reads a destination as a named folder, a folder per month or a folder per colour", () => {
    const [dups, , , photos] = rulesOf("photos");
    expect(destinationOf(dups)).toEqual({ kind: "folder", name: "Duplicates" });
    expect(destinationOf(photos)).toEqual({ kind: "pattern", label: "by colour" });
    expect(destinationOf(rulesOf("months")[0])).toEqual({ kind: "pattern", label: "by month" });
    expect(destinationOf({ ...dups, then: { type: "move", to: "Photos/{year}/{month} {month-name}" } })).toEqual({ kind: "pattern", label: "Photos, by month" });
    expect(destinationOf({ ...dups, then: { type: "flag" } })).toBeNull();
    expect([BY_COLOUR, BY_MONTH]).toEqual(["{tone}", "{year}-{month}"]);
  });
  it("renames a folder, trimming it and never taking a pattern or an empty name", () => {
    const [dups] = rulesOf("photos");
    expect(withFolder(dups, "  Copies  ").then).toEqual({ type: "move", to: "Copies" });
    expect(withFolder(dups, "x".repeat(60)).then).toEqual({ type: "move", to: "x".repeat(40) });
    expect(withFolder(dups, "   ")).toBe(dups);
    expect(withFolder(dups, "{evil}")).toBe(dups);
  });
  it("reorders without losing a rule, and ignores moves off the ends", () => {
    const rules = rulesOf("downloads");
    const names = (r: Rule[]) => r.map((x) => x.name);
    expect(names(reorder(rules, 0, 1))).toEqual(["Documents", "Duplicates", "Screenshots", "Videos", "Photos"]);
    expect(names(reorder(rules, 4, 0))).toEqual(["Photos", "Duplicates", "Documents", "Screenshots", "Videos"]);
    expect(reorder(rules, 0, -1)).toBe(rules);
    expect(reorder(rules, 4, 5)).toBe(rules);
  });
});

describe("describe it", () => {
  const describeIt = (text: string, rules: Rule[] = []) => addDescribed(rules, text, makeId);
  it("turns a sentence into a rule at the top of the list", () => {
    const r = describeIt("put screenshots in their own folder", rulesOf("colour"));
    expect(r.ok && r.rules.map((x) => x.name)).toEqual(["Screenshots", "Photos"]);
    expect(r.ok && r.rules[0]).toMatchObject({ enabled: true, when: [{ field: "screenshot", op: "is" }], then: { type: "move", to: "Screenshots" } });
  });
  it.each([
    ["videos into a folder called Clips", "Clips"],
    ["move PDFs into Paperwork", "Paperwork"],
    ["photos by colour", "Photos/{tone}"],
    ["photos by month", "Photos/{year}/{month} {month-name}"],
    ["duplicates into Spare copies", "Spare copies"],
  ])("%s", (text, to) => {
    const r = describeIt(text);
    expect(r.ok && r.rules[0].then).toEqual({ type: "move", to });
  });
  it("replaces the rule that already catches the same files", () => {
    const r = describeIt("screenshots into Screens", rulesOf("downloads"));
    expect(r.ok && r.rules.filter((x) => x.name === "Screenshots")).toHaveLength(1);
    expect(r.ok && r.rules[0].then).toEqual({ type: "move", to: "Screens" });
  });
  it("always makes a move, because Move or Copy is chosen for the whole run", () => {
    const r = describeIt("copy invoices into Finance");
    expect(r.ok && r.rules[0].then).toEqual({ type: "move", to: "Finance" });
  });
  it("refuses what it can't place: no subject, renames, tags and flags", () => {
    for (const text of ["", "asdf qwer", "make it nice", "rename photos with the date", "tag receipts as Taxes", "flag duplicates"]) expect(describeIt(text).ok).toBe(false);
  });
  it("says which words it did not understand", () => {
    const r = describeIt("put the wobbly photos into Odd");
    expect(r.ok && r.unknown).toEqual(["wobbly"]);
  });
  it("only sorts everything when asked to", () => {
    expect(describeIt("sort everything by type").ok).toBe(true);
  });
});

describe("plan maths", () => {
  it("counts files, photos, videos, duplicates and the space the copies take", () => {
    const files = mixed();
    files[3].size = 2_400_000;
    expect(folderStats(files)).toEqual({ files: 9, photos: 5, videos: 1, duplicates: 1, inDuplicates: 2_400_000 });
    expect(formatSpace(2_400_000)).toBe("2.4 MB");
    expect(formatSpace(0)).toBe("0 MB");
  });
  it("never calls the size of the copies space that will be freed", () => {
    expect(DUPLICATE_SPACE.label).toBe("In duplicates");
    expect(DUPLICATE_SPACE.note).toMatch(/kept/);
    expect(DUPLICATE_SPACE.note).toMatch(/separate step/);
    expect(`${DUPLICATE_SPACE.label} ${DUPLICATE_SPACE.note}`).not.toMatch(/free/i);
  });
  it("the sentence says exactly what the plan holds, for every recipe", () => {
    for (const r of RECIPES) {
      const files = mixed();
      const p = plan(files, structuredClone(r.pack.rules));
      const c = planCounts(p, files.length);
      expect(c.moved).toBe(p.ops.length);
      expect(c.folders).toBe(new Set(p.ops.map((o) => o.to!.dir.join("/"))).size);
      expect(c.moved + c.stay).toBe(files.length);
      expect(planSentence(c, "move")).toBe(`Move ${c.moved} files into ${c.folders} folder${c.folders === 1 ? "" : "s"}, all new`);
    }
  });
  it("says which folders are new", () => {
    const files = mixed();
    const rules = rulesOf("downloads");
    const some = planCounts(plan(files, rules, false, [["Pictures"], ["Videos"]]), files.length);
    expect(planSentence(some, "move")).toBe("Move 8 files into 5 folders, 3 new");
    const none = planCounts(plan(files, rules, false, [["Pictures"], ["Videos"], ["Documents"], ["Screenshots"], ["Duplicates"]]), files.length);
    expect(planSentence(none, "copy")).toBe("Copy 8 files into 5 folders");
  });
  it("words the empty plan, the files that stay and the button", () => {
    const nothing = planCounts(plan(mixed(), []), 9);
    expect(planSentence(nothing, "move")).toBe("Nothing to move with these rules");
    expect(goLabel(nothing, "move")).toBe("Switch on a rule first");
    expect(staySentence({ moved: 8, folders: 5, fresh: 5, stay: 1 })).toBe("1 file stays where it is · duplicates are kept, never deleted");
    expect(staySentence({ moved: 780, folders: 7, fresh: 7, stay: 285 })).toBe("285 files stay where they are · duplicates are kept, never deleted");
    expect(staySentence({ moved: 9, folders: 5, fresh: 5, stay: 0 })).toBe("Duplicates are kept, never deleted");
    expect(goLabel({ moved: 9, folders: 5, fresh: 5, stay: 0 }, "copy")).toBe("Copy files");
    expect(planSentence({ moved: 1065, folders: 1, fresh: 1, stay: 0 }, "move")).toBe("Move 1,065 files into 1 folder, all new");
  });
  it("words the result and the undo question from real counts", () => {
    expect(doneNote(2, 27)).toBe("2 names were taken, so those files were saved as “name (1).jpg”. The 27 duplicates are in their own folder; nothing was deleted. Removing them is a separate step you choose later.");
    expect(doneNote(1, 1)).toBe("1 name was taken, so that file was saved as “name (1).jpg”. The 1 duplicate is in its own folder; nothing was deleted. Removing it is a separate step you choose later.");
    expect(doneNote(0, 0)).toBe("Nothing was deleted.");
    expect(confirmText("move", 780, 7)).toBe("Put all 780 files back where they were? The 7 new folders will be removed.");
    expect(confirmText("move", 1, 0)).toBe("Put the file back where it was?");
    expect(confirmText("copy", 12, 1)).toBe("Remove all 12 copies and the 1 new folder?");
    expect(seconds(4420)).toBe("4.4 s");
  });
});

describe("stage model", () => {
  const many = () => {
    const files: FileFacts[] = [];
    for (let i = 0; i < 400; i++) files.push(photo(`IMG_${String(i).padStart(4, "0")}.jpg`, (["warm", "cool", "dark", "green"] as const)[i % 4]));
    for (let i = 0; i < 60; i++) files.push(file(`Screenshot ${i}.png`));
    for (let i = 0; i < 30; i++) files.push(file(`clip ${i}.mov`));
    for (let i = 0; i < 40; i++) files.push(file(`doc ${i}.pdf`));
    return files;
  };
  it("shows a fixed number of prints with every look represented", () => {
    const files = many();
    const tiles = pickTiles(files);
    expect(tiles).toHaveLength(TILE_MAX);
    expect(new Set(tiles).size).toBe(TILE_MAX);
    for (const look of [".jpg", ".png", ".mov", ".pdf"]) expect(tiles.filter((t) => t.name.endsWith(look)).length).toBeGreaterThanOrEqual(3);
    expect(pickTiles(files.slice(0, 10))).toHaveLength(10);
  });
  it("keeps likely copies among the prints", () => {
    const files = many();
    files[7].size = files[8].size = 4321;
    expect(pickTiles(files).some((t) => t.id === files[8].id)).toBe(true);
  });
  it("gives every card its exact count, shared out over the prints that fly to it", () => {
    const files = many();
    const rules = rulesOf("photos");
    const p = plan(files, rules);
    const tiles = pickTiles(files).map((f) => f.id);
    const m = stageModel(p, tiles, files.length, rules.map((r) => r.id));
    expect(m.cards.map((c) => c.name)).toEqual(["Screenshots", "Videos", "Golden hour", "Green hills", "Night & moody", "Sky & sea"]);
    expect(m.cards.every((c) => c.isNew)).toBe(true);
    m.cards.forEach((card, i) => {
      const sum = m.dests.reduce((a, d, t) => (d === i ? a + m.weights[t] : a), 0);
      expect(sum).toBe(card.total);
    });
    expect(m.moved).toBe(p.ops.length);
    expect(m.moved + m.stay).toBe(files.length);
  });
  it("gathers the folders that don't fit into a last card", () => {
    const files: FileFacts[] = [];
    for (let y = 0; y < 2; y++) for (let mo = 0; mo < 12; mo++) files.push(photo(`p${y}-${mo}.jpg`, "warm", { taken: new Date(2024 + y, mo, 5).getTime() }));
    const rules = rulesOf("months");
    const p = plan(files, rules);
    const m = stageModel(p, files.map((f) => f.id), files.length, rules.map((r) => r.id));
    expect(p.folders).toHaveLength(24);
    expect(m.cards).toHaveLength(CARD_MAX);
    expect(m.cards[CARD_MAX - 1]).toEqual({ name: "13 more folders", total: 13, isNew: true });
    expect(m.cards.reduce((a, c) => a + c.total, 0)).toBe(24);
    expect(Math.max(...m.dests)).toBe(CARD_MAX - 1);
  });
});

describe("duplicates", () => {
  it("hashes only files that share a size with another", () => {
    const files = [file("a.jpg", { size: 10 }), file("b.jpg", { size: 10 }), file("c.jpg", { size: 11 }), file("empty-1", { size: 0 }), file("empty-2", { size: 0 })];
    expect([...hashCandidates(files)].sort()).toEqual(["a.jpg", "b.jpg"]);
  });
  it("calls files copies only when size and content both match, keeping the plainest name as the original", () => {
    const files = [file("IMG_1 copy.jpg", { size: 10 }), file("IMG_1.jpg", { size: 10 }), file("other.jpg", { size: 10 }), file("IMG_1 copy 2.jpg", { size: 10 })];
    const hashes = new Map([["IMG_1 copy.jpg", "aa"], ["IMG_1.jpg", "aa"], ["other.jpg", "bb"], ["IMG_1 copy 2.jpg", "aa"]]);
    expect(markDuplicates(files, hashes)).toBe(2);
    expect(files.map((f) => f.duplicateOf)).toEqual(["IMG_1.jpg", undefined, undefined, "IMG_1.jpg"]);
  });
  it("does not trust a matching hash across different sizes, and clears old marks", () => {
    const files = [file("a.bin", { size: 10, duplicateOf: "gone" }), file("b.bin", { size: 20 })];
    expect(markDuplicates(files, new Map([["a.bin", "aa"], ["b.bin", "aa"]]))).toBe(0);
    expect(files[0].duplicateOf).toBeUndefined();
  });
});

describe("name clashes", () => {
  it("numbers a taken name before the extension", () => {
    expect(withNumber("photo.jpg", 1)).toBe("photo (1).jpg");
    expect(withNumber("photo (1).jpg", 2)).toBe("photo (1) (2).jpg");
    expect(withNumber("archive.tar.gz", 1)).toBe("archive.tar (1).gz");
    expect(withNumber("README", 3)).toBe("README (3)");
    expect(withNumber("写真.heic", 1)).toBe("写真 (1).heic");
  });
  it("plans a numbered name when the folder already holds that name, and counts it", async () => {
    const root = memoryFolder("root").add("photo.jpg", 5).add("Pictures/photo.jpg", 9).add("Pictures/photo (1).jpg", 7);
    const scan = await scanFolder(root, { recursive: true });
    const p = makePlan(scan.files.filter((f) => !f.dir.length), rulesOf("downloads"), { now: NOW, existingDirs: scan.dirs });
    expect(p.ops).toHaveLength(1);
    expect(p.ops[0].to).toEqual({ dir: ["Pictures"], name: "photo.jpg" });
    const all = makePlan(scan.files, rulesOf("downloads"), { now: NOW, existingDirs: scan.dirs });
    expect(all.ops.map((o) => o.to!.name)).toEqual(["photo (2).jpg"]);
    expect(all.clashes).toBe(1);
  });
  it("never overwrites: a name taken after planning gets a number at apply time, and the result says so", async () => {
    const root = memoryFolder("root").add("a.jpg", 5).add("b.jpg", 6);
    const scan = await scanFolder(root, { recursive: false });
    const p = makePlan(scan.files, rulesOf("downloads"), { now: NOW, existingDirs: scan.dirs });
    root.add("Pictures/a.jpg", 99);
    const store = memoryJournal();
    const run = await startRun(store, { kind: "sample", name: "root" }, p.ops);
    const summary = await applyRun(store, localSource(root), run.id);
    expect(summary.renamed).toBe(1);
    expect([...root.snapshot()].sort()).toEqual([["Pictures/", -1], ["Pictures/a (1).jpg", 5], ["Pictures/a.jpg", 99], ["Pictures/b.jpg", 6]]);
  });
});

describe("journal and undo", () => {
  const start = async (copy = false) => {
    const root = memoryFolder("root", { nativeMove: true }).add("a.jpg", 5).add("b.pdf", 6).add("c.mov", 7).add("keep.dmg", 8);
    const before = new Map(root.snapshot());
    const scan = await scanFolder(root, { recursive: false });
    const rules = rulesOf("downloads");
    const p = makePlan(scan.files, rules, { now: NOW, copyInstead: copy, existingDirs: scan.dirs });
    const store = memoryJournal();
    const run = await startRun(store, { kind: "sample", name: "root" }, p.ops, undefined, { rules, copy });
    return { root, before, store, run, p };
  };
  it("writes every step to the journal before any file is touched", async () => {
    const { root, before, store, run, p } = await start();
    const saved = await store.getRun(run.id);
    expect(saved!.ops.map((o) => o.status)).toEqual(p.ops.map(() => "pending"));
    expect(saved!.run).toMatchObject({ state: "applying", total: 3, createdDirs: [] });
    expect(saved!.run.intent!.rules.map((r) => r.name)).toEqual(["Duplicates", "Documents", "Screenshots", "Videos", "Photos"]);
    expect(root.snapshot()).toEqual(before);
  });
  it("marks a step as started in the journal before the file moves", async () => {
    const { root, store, run } = await start();
    const seen: string[] = [];
    const watching = { ...store, updateOp: async (id: string, op: Parameters<typeof store.updateOp>[1]) => {
      if (op.status === "doing") seen.push(`${op.from.name}:${root.find(op.from.name) ? "still there" : "gone"}`);
      return store.updateOp(id, op);
    } };
    await applyRun(watching, localSource(root), run.id, { concurrency: 1 });
    expect(seen.sort()).toEqual(["a.jpg:still there", "b.pdf:still there", "c.mov:still there"]);
  });
  it("put everything back restores the exact tree and removes the folders it made", async () => {
    const { root, before, store, run } = await start();
    const applied = await applyRun(store, localSource(root), run.id);
    expect(applied).toMatchObject({ done: 3, foldersMade: 3, renamed: 0, stopped: null });
    expect([...root.snapshot().keys()].sort()).toEqual(["Documents/", "Documents/b.pdf", "Pictures/", "Pictures/a.jpg", "Videos/", "Videos/c.mov", "keep.dmg"]);
    const undone = await undoRun(store, localSource(root), run.id);
    expect(undone).toMatchObject({ done: 3, foldersRemoved: 3, failed: [] });
    expect(root.snapshot()).toEqual(before);
    expect((await store.getRun(run.id))!.run.state).toBe("undone");
  });
  it("leaves a folder it made in place when something else is in it", async () => {
    const { root, store, run } = await start();
    await applyRun(store, localSource(root), run.id);
    root.add("Pictures/new.jpg", 3);
    const undone = await undoRun(store, localSource(root), run.id);
    expect(undone.foldersRemoved).toBe(2);
    expect([...root.snapshot().keys()].sort()).toEqual(["Pictures/", "Pictures/new.jpg", "a.jpg", "b.pdf", "c.mov", "keep.dmg"]);
  });
  it("removing the copies leaves the originals untouched", async () => {
    const { root, before, store, run } = await start(true);
    await applyRun(store, localSource(root), run.id);
    expect(root.snapshot().size).toBe(before.size + 6);
    await undoRun(store, localSource(root), run.id);
    expect(root.snapshot()).toEqual(before);
  });
  it("a tab closed part way can be put back from the journal alone", async () => {
    const { root, before, store, run } = await start();
    let moved = 0;
    await applyRun(store, localSource(root), run.id, { concurrency: 1, onProgress: (done) => (moved = done), stop: () => moved >= 1 });
    const cut = await store.getRun(run.id);
    expect(cut!.run.state).toBe("applying");
    expect(cut!.ops.filter((o) => o.status === "done").length).toBeGreaterThan(0);
    expect(cut!.ops.filter((o) => o.status === "pending").length).toBeGreaterThan(0);
    const back = await undoRun(store, localSource(root), run.id);
    expect(back.stopped).toBeNull();
    expect(root.snapshot()).toEqual(before);
  });
  it("keeps going past a file that fails, lists it with a reason, and can try it again", async () => {
    let locked = true;
    const root = memoryFolder("root", { fault: (op, name) => (locked && op === "read" && name === "b.pdf" ? new DOMException("locked", "NoModificationAllowedError") : null) });
    root.add("a.jpg", 5).add("b.pdf", 6).add("c.mov", 7);
    locked = false;
    const scan = await scanFolder(root, { recursive: false });
    locked = true;
    const p = makePlan(scan.files, rulesOf("downloads"), { now: NOW, existingDirs: scan.dirs });
    const store = memoryJournal();
    const run = await startRun(store, { kind: "sample", name: "root" }, p.ops);
    const first = await applyRun(store, localSource(root), run.id);
    expect(first.done).toBe(2);
    expect(first.failed).toEqual([{ name: "b.pdf", reason: "It's open or locked in another app." }]);
    expect(root.find("b.pdf")).not.toBeNull();
    locked = false;
    expect(await retryFailed(store, run.id)).toBe(1);
    const second = await applyRun(store, localSource(root), run.id);
    expect(second).toMatchObject({ done: 3, failed: [] });
    expect([...root.snapshot().keys()].sort()).toEqual(["Documents/", "Documents/b.pdf", "Pictures/", "Pictures/a.jpg", "Videos/", "Videos/c.mov"]);
  });
  it("pauses when permission is taken away mid-run and finishes once it is back", async () => {
    let allowed = true;
    let moves = 0;
    const root = memoryFolder("root", { nativeMove: true, fault: (op) => (op === "move" && (!allowed || ++moves > 1) ? ((allowed = false), new DOMException("denied", "NotAllowedError")) : null) });
    root.add("a.jpg", 5).add("b.pdf", 6).add("c.mov", 7);
    const scan = await scanFolder(root, { recursive: false });
    const p = makePlan(scan.files, rulesOf("downloads"), { now: NOW, existingDirs: scan.dirs });
    const store = memoryJournal();
    const run = await startRun(store, { kind: "sample", name: "root" }, p.ops);
    const paused = await applyRun(store, localSource(root), run.id, { concurrency: 1 });
    expect(paused.stopped).toBe("Permission to edit this folder was taken away.");
    expect(paused.done).toBe(1);
    expect(paused.failed).toEqual([]);
    allowed = true;
    moves = -10;
    const finished = await applyRun(store, localSource(root), run.id, { concurrency: 1 });
    expect(finished).toMatchObject({ done: 3, stopped: null });
  });
});
