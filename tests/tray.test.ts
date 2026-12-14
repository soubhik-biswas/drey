import { describe, expect, it } from "vitest";
import { FAILED_LINGER_MS, KEEP_FINISHED, LINGER_MS, PREVIEWS_JOB, UNDO_FOR_MS, createTray, entryPercent, entryText, keepUndo, runsInTray, saysPreviewsInHeader, trayHeading } from "@/client/tray";
import { UNDO_WINDOW_MS } from "@/lib/deleted";

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, pass: (ms: number) => (t += ms) };
}

describe("the tray's list of work", () => {
  it("adds work, follows its progress and shows the newest first", () => {
    const c = clock();
    const t = createTray(c.now);
    let told = 0;
    const stop = t.subscribe(() => told++);
    t.put({ id: "previews", title: "Making previews", state: "running", progress: { done: 2, total: 18 } });
    c.pass(10);
    const check = t.add({ title: "Checking this folder", state: "running" });
    expect(t.entries.map((e) => e.id)).toEqual([check, "previews"]);

    c.pass(10);
    t.put({ id: "previews", title: "Making previews", state: "running", progress: { done: 12, total: 18 } });
    expect(t.entries.map((e) => e.id)).toEqual([check, "previews"]);
    expect(entryText(t.entries[1])).toBe("Making previews: 12 of 18");
    expect(entryPercent(t.entries[1])).toBe(66);
    expect(entryPercent(t.entries[0])).toBeNull();

    c.pass(10);
    t.put({ id: "previews", title: "Previews are ready", state: "done", announce: true });
    expect(t.entries[0]).toMatchObject({ id: "previews", state: "done", title: "Previews are ready" });
    expect(entryText(t.entries[0])).toBe("Previews are ready");
    expect(told).toBe(4);
    stop();
    t.remove(check);
    expect(told).toBe(4);
  });

  it("gives a new list each time, so a screen that watches it redraws", () => {
    const t = createTray();
    const before = t.entries;
    t.add({ title: "Checking this folder", state: "running" });
    expect(t.entries).not.toBe(before);
  });

  it("keeps only the last few finished entries but never drops running work", () => {
    const c = clock();
    const t = createTray(c.now);
    t.add({ id: "run", title: "Reading your storage", state: "running" });
    for (let i = 0; i < KEEP_FINISHED + 3; i++) {
      c.pass(1);
      t.add({ id: `done-${i}`, title: `Moved ${i}`, state: "done", undo: { run: () => {} } });
    }
    const finished = t.entries.filter((e) => e.state !== "running");
    expect(finished).toHaveLength(KEEP_FINISHED);
    expect(finished[0].id).toBe(`done-${KEEP_FINISHED + 2}`);
    expect(t.entries.some((e) => e.id === "run")).toBe(true);

    t.clearFinished();
    expect(t.entries.map((e) => e.id)).toEqual(["run"]);
  });

  it("drops finished work after a short while, failed work a little later, and Undo when it runs out", () => {
    const c = clock();
    const t = createTray(c.now);
    t.add({ id: "ok", title: "Folder checked", state: "done" });
    t.add({ id: "bad", title: "Couldn't check this folder", state: "failed" });
    t.add({ id: "undo", title: "Moved 3 items to Goa 2026", state: "done", undo: { run: () => {}, until: c.now() + UNDO_FOR_MS } });
    t.add({ id: "run", title: "Reading your storage", state: "running" });
    expect(t.nextLeave()).toBe(c.now() + LINGER_MS);

    c.pass(LINGER_MS - 1);
    t.sweep();
    expect(t.entries).toHaveLength(4);
    c.pass(1);
    t.sweep();
    expect(t.entries.map((e) => e.id).sort()).toEqual(["bad", "run", "undo"]);
    c.pass(FAILED_LINGER_MS - LINGER_MS);
    t.sweep();
    expect(t.entries.map((e) => e.id).sort()).toEqual(["run", "undo"]);
    c.pass(UNDO_FOR_MS);
    t.sweep();
    expect(t.entries.map((e) => e.id)).toEqual(["run"]);
    expect(t.nextLeave()).toBeUndefined();
  });

  it("runs Undo once, removes the entry, and refuses once the time is up", () => {
    const c = clock();
    const t = createTray(c.now);
    let ran = 0;
    const a = t.add({ title: "Deleted Tickets.pdf", state: "done", undo: { run: () => ran++, until: c.now() + 1000 } });
    expect(t.undo(a)).toBe(true);
    expect(ran).toBe(1);
    expect(t.entries).toHaveLength(0);
    expect(t.undo(a)).toBe(false);

    const b = t.add({ title: "Deleted Notes.txt", state: "done", undo: { run: () => ran++, until: c.now() + 1000 } });
    c.pass(1000);
    expect(t.undo(b)).toBe(false);
    expect(ran).toBe(1);
    expect(t.entries).toHaveLength(0);
  });
});

describe("one Undo shared by the toast and the tray", () => {
  function setup() {
    const t = createTray();
    const seen = { ran: 0, dismissed: [] as string[], once: () => {} };
    const entry = keepUndo(t, "Moved 3 items to Goa 2026", () => seen.ran++, {
      show: (once) => ((seen.once = once), "toast-1"),
      dismiss: (id) => seen.dismissed.push(id),
    });
    return { t, seen, entry };
  }

  it("used in the tray, it closes the toast and cannot run again from there", () => {
    const { t, seen, entry } = setup();
    expect(t.entries[0]).toMatchObject({ id: entry, state: "done", title: "Moved 3 items to Goa 2026" });
    expect(t.undo(entry)).toBe(true);
    expect(seen.ran).toBe(1);
    expect(seen.dismissed).toEqual(["toast-1"]);
    seen.once();
    expect(seen.ran).toBe(1);
  });

  it("used in the toast, it leaves the tray", () => {
    const { t, seen, entry } = setup();
    seen.once();
    expect(seen.ran).toBe(1);
    expect(t.entries).toHaveLength(0);
    expect(t.undo(entry)).toBe(false);
    expect(seen.ran).toBe(1);
  });

  it("does nothing once its time has run out, and still leaves the tray", () => {
    const c = clock();
    const t = createTray(c.now);
    const seen = { ran: 0 };
    const entry = keepUndo(t, "Deleted Tickets.pdf", () => seen.ran++, undefined, c.now() + 1000);
    c.pass(999);
    expect(t.entries[0].undo?.until).toBe(c.now() + 1);
    c.pass(1);
    expect(t.undo(entry)).toBe(false);
    expect(seen.ran).toBe(0);
    expect(t.entries).toHaveLength(0);
    expect(t.undo(entry)).toBe(false);
    expect(seen.ran).toBe(0);
  });

  it("still works a moment before its time runs out", () => {
    const c = clock();
    const t = createTray(c.now);
    let ran = 0;
    const entry = keepUndo(t, "Deleted Tickets.pdf", () => ran++, undefined, c.now() + 1000);
    c.pass(999);
    expect(t.undo(entry)).toBe(true);
    expect(ran).toBe(1);
  });

  it("is offered for exactly as long as the server can still undo a delete", () => {
    expect(UNDO_FOR_MS).toBe(UNDO_WINDOW_MS);
    const t = createTray();
    const before = Date.now();
    keepUndo(t, "Deleted Tickets.pdf", () => {});
    const until = t.entries[0].undo!.until!;
    expect(until).toBeGreaterThanOrEqual(before + UNDO_FOR_MS);
    expect(until).toBeLessThanOrEqual(Date.now() + UNDO_FOR_MS);
  });
});

describe("the tray's heading", () => {
  it("counts everything that is running, uploads and background work together", () => {
    expect(trayHeading({ running: 1 })).toBe("1 in progress");
    expect(trayHeading({ running: 1204, conflicts: 2, paused: true, failed: 1 })).toBe("1,204 in progress");
  });

  it("says what needs attention once nothing is running, and All done otherwise", () => {
    expect(trayHeading({ running: 0, conflicts: 1 })).toBe("1 file needs a choice");
    expect(trayHeading({ running: 0, conflicts: 3, paused: true })).toBe("3 files need a choice");
    expect(trayHeading({ running: 0, paused: true, failed: 2 })).toBe("Uploads paused");
    expect(trayHeading({ running: 0, failed: 2 })).toBe("2 didn't finish");
    expect(trayHeading({ running: 0 })).toBe("All done");
  });
});

describe("saying that previews are being made, once", () => {
  it("leaves it to the tray while the tray has a running row for it", () => {
    const t = createTray();
    t.put({ id: PREVIEWS_JOB, title: "Making previews", state: "running", progress: { done: 2, total: 18 } });
    expect(runsInTray(t.entries, PREVIEWS_JOB)).toBe(true);
    expect(saysPreviewsInHeader(16, true, runsInTray(t.entries, PREVIEWS_JOB))).toBe(false);
  });

  it("says it in the folder header when the tray has no running row for it", () => {
    const t = createTray();
    expect(saysPreviewsInHeader(16, true, runsInTray(t.entries, PREVIEWS_JOB))).toBe(true);
    t.add({ title: "Checking this folder", state: "running" });
    expect(saysPreviewsInHeader(16, true, runsInTray(t.entries, PREVIEWS_JOB))).toBe(true);
    t.put({ id: PREVIEWS_JOB, title: "Previews are ready", state: "done" });
    expect(runsInTray(t.entries, PREVIEWS_JOB)).toBe(false);
  });

  it("says nothing when no previews are waiting, or while another folder's list is still on screen", () => {
    expect(saysPreviewsInHeader(0, true, false)).toBe(false);
    expect(saysPreviewsInHeader(16, false, false)).toBe(false);
  });
});
