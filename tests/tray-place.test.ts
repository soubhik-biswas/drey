import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { TrayEntry } from "@/client/tray";
import { closeOffer, offerTrayDock, startsFolded, trayDock, trayPlace, undoPending, unsettled, watchTrayDock } from "@/client/tray-place";

const read = (file: string) => fs.readFileSync(path.join(__dirname, "..", "src", file), "utf8");
const entry = (over: Partial<TrayEntry>): TrayEntry => ({ id: "e", title: "Moved 2 files to Goa", state: "done", at: 0, ...over });
const NOW = 1_000_000;

describe("where the tray sits", () => {
  it("floats above the bar that belongs to the screen it is on", () => {
    expect(trayPlace({ docked: false, bottomBar: true, viewerBar: false })).toBe("page");
    expect(trayPlace({ docked: false, bottomBar: false, viewerBar: true })).toBe("viewer");
    expect(trayPlace({ docked: false, bottomBar: false, viewerBar: false })).toBe("bare");
  });

  it("goes to the place an editor sets aside, whatever screen that editor is on", () => {
    expect(trayPlace({ docked: true, bottomBar: true, viewerBar: false })).toBe("docked");
    expect(trayPlace({ docked: true, bottomBar: false, viewerBar: true })).toBe("docked");
    expect(trayPlace({ docked: true, bottomBar: false, viewerBar: false })).toBe("docked");
  });

  it("starts as one line in an editor, and on a phone with nothing uploading", () => {
    expect(startsFolded({ place: "docked", narrow: false, uploads: 3 })).toBe(true);
    expect(startsFolded({ place: "viewer", narrow: true, uploads: 0 })).toBe(true);
    expect(startsFolded({ place: "viewer", narrow: true, uploads: 2 })).toBe(false);
    expect(startsFolded({ place: "page", narrow: false, uploads: 0 })).toBe(false);
  });

  it("hands the tray the editor's element and takes it back when the editor closes", () => {
    const first = {} as HTMLElement;
    const second = {} as HTMLElement;
    let told = 0;
    const stop = watchTrayDock(() => told++);
    expect(offerTrayDock(null)).toBeUndefined();
    expect(trayDock()).toBeNull();

    const leaveFirst = offerTrayDock(first)!;
    expect(trayDock()).toBe(first);
    const leaveSecond = offerTrayDock(second)!;
    expect(trayDock()).toBe(second);

    leaveFirst();
    expect(trayDock()).toBe(second);
    leaveSecond();
    expect(trayDock()).toBeNull();
    expect(told).toBe(3);
    stop();
  });

  it("is given its place below the picture editor's buttons, inside the editor's own column", () => {
    const editor = read("components/viewer/ImageEditor.tsx");
    const buttons = editor.indexOf("Save as a copy");
    const dock = editor.indexOf("<div ref={offerTrayDock} />");
    expect(buttons).toBeGreaterThan(0);
    expect(dock).toBeGreaterThan(buttons);
    const panel = read("components/UploadPanel.tsx");
    expect(panel).toContain("createPortal(panel, dock)");
    expect(panel).toMatch(/place === "docked"\s*\? "mt-4 rounded-\[12px\]"/);
  });
});

describe("closing the tray", () => {
  it("offers Close on a folded tray once everything in it has finished", () => {
    expect(closeOffer({ folded: true, statuses: ["done", "skipped", "cancelled"], entries: [], now: NOW })).toBe("close");
    expect(closeOffer({ folded: true, statuses: [], entries: [entry({ state: "done" })], now: NOW })).toBe("close");
    expect(closeOffer({ folded: true, statuses: [], entries: [entry({ state: "failed" })], now: NOW })).toBe("close");
  });

  it("leaves closing an open tray to Clear finished", () => {
    expect(closeOffer({ folded: false, statuses: ["done"], entries: [], now: NOW })).toBe("none");
  });

  it("never lets running or unfinished work be closed away", () => {
    for (const status of ["queued", "starting", "uploading", "conflict", "paused", "error"] as const) {
      expect(closeOffer({ folded: true, statuses: ["done", status], entries: [], now: NOW }), status).toBe("none");
      expect(unsettled([status])).toBe(1);
    }
    expect(closeOffer({ folded: true, statuses: ["done"], entries: [entry({ state: "running" })], now: NOW })).toBe("none");
    expect(closeOffer({ folded: true, statuses: [], entries: [], now: NOW })).toBe("none");
  });

  it("asks first when closing would give up an Undo that still works", () => {
    const live = entry({ id: "a", undo: { run: () => {}, until: NOW + 60_000 } });
    const spent = entry({ id: "b", undo: { run: () => {}, until: NOW - 1 } });
    const open = entry({ id: "c", undo: { run: () => {} } });
    expect(closeOffer({ folded: true, statuses: ["done"], entries: [live], now: NOW })).toBe("ask");
    expect(closeOffer({ folded: true, statuses: [], entries: [spent], now: NOW })).toBe("close");
    expect(undoPending([live, spent, open, entry({ id: "d" })], NOW)).toBe(2);
  });
});
