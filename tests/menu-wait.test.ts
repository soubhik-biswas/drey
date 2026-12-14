import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { waitingPress } from "@/components/ui/menu-wait";
import { WAITS, fileMenu, type MenuCan, type MenuItem } from "@/components/library/file-menu";
import type { MenuAction, MenuEntry } from "@/components/ui/Menu";

const SRC = path.join(__dirname, "..", "src");
const read = (file: string) => fs.readFileSync(path.join(SRC, file), "utf8");

function watch() {
  const seen: string[] = [];
  return { seen, on: { busy: (b: boolean) => seen.push(b ? "busy" : "idle"), done: () => seen.push("done") } };
}

const later = () => {
  let settle!: { ok: () => void; fail: () => void };
  const promise = new Promise<void>((ok, fail) => (settle = { ok, fail: () => fail(new Error("no")) }));
  return { promise, settle };
};

const flat = (items: MenuEntry[]): MenuAction[] =>
  items.flatMap((e) => (typeof e === "string" || "heading" in e ? [] : "submenu" in e ? flat(e.items) : [e]));

describe("a menu action that answers later", () => {
  it("shows it is working until the answer, then lets the menu close", async () => {
    const w = watch();
    const job = later();
    const press = waitingPress(() => job.promise, w.on);
    press();
    expect(w.seen).toEqual(["busy"]);
    job.settle.ok();
    await job.promise;
    await Promise.resolve();
    expect(w.seen).toEqual(["busy", "idle", "done"]);
  });

  it("ignores a second press while the first is still out", async () => {
    const w = watch();
    let runs = 0;
    const job = later();
    const press = waitingPress(() => (runs++, job.promise), w.on);
    press();
    press();
    press();
    expect(runs).toBe(1);
    job.settle.ok();
    await job.promise;
    await Promise.resolve();
    press();
    expect(runs).toBe(2);
  });

  it("stops waiting when the action fails, so the item never stays stuck", async () => {
    const w = watch();
    const job = later();
    waitingPress(() => job.promise, w.on)();
    job.settle.fail();
    await job.promise.catch(() => {});
    await Promise.resolve();
    expect(w.seen).toEqual(["busy", "idle", "done"]);
  });

  it("finishes at once for an action that does not wait, or that throws", () => {
    const plain = watch();
    waitingPress(() => undefined, plain.on)();
    expect(plain.seen).toEqual(["done"]);
    const thrown = watch();
    waitingPress(() => {
      throw new Error("no");
    }, thrown.on)();
    expect(thrown.seen).toEqual(["done"]);
  });
});

describe("the menu item for a waiting action", () => {
  const menu = read("components/ui/Menu.tsx");

  it("keeps the menu open, says it is busy and swaps its icon for the waiting mark", () => {
    const item = menu.slice(menu.indexOf("function WaitingItem"), menu.indexOf("function Entry"));
    expect(item).toContain("closeOnClick={false}");
    expect(item).toContain("aria-busy={busy || undefined}");
    expect(item).toContain("waitingPress(");
    expect(menu).toContain("{busy ? <WaitMark size={18}");
    expect(menu).toContain("if (item.waits) return <WaitingItem");
  });

  it("is used for asking the owner to bring a file back, and only there in the file menu", () => {
    const guest: MenuCan = { star: true, modify: true, upload: true, share: false, download: true, owner: false, member: true, keeping: true };
    const archived: MenuItem = { folder: false, starred: false, locked: false, archived: true, comingBack: false, media: false, picture: false, asked: false };
    const entries = flat(fileMenu(archived, guest, "library", { run: () => Promise.resolve() }));
    expect(WAITS).toEqual(["askBack"]);
    expect(entries.filter((e) => e.waits).map((e) => e.label)).toEqual(["Ask the owner to bring it back"]);
    expect(entries.find((e) => e.waits)?.onSelect?.()).toBeInstanceOf(Promise);
    expect(read("components/Browser.tsx")).toContain('case "askBack":\n            return handlers.current.askBack(key);');
  });

  it("is used where a page's menu sends a change and has nothing else to show for it", () => {
    expect(read("components/starred/StarredPage.tsx")).toContain("onSelect: () => unstar(i), waits: true");
    const memories = read(path.join("app", "(app)", "memories", "page.tsx"));
    expect(memories).toContain("onSelect: () => hide(g, true), waits: true");
    expect(memories).toContain("onSelect: () => turn(false), waits: true");
    expect(read(path.join("app", "(app)", "places", "[id]", "page.tsx")).match(/waits: true/g)).toHaveLength(3);
  });
});
