import { describe, expect, it } from "vitest";
import { CLICK, KEYS, MOD, abilities, asksForShortcuts, isApple, isTyping, keyCap, shortcutGroups, spokenKeys } from "@/client/shortcuts";

const PATHS = ["/home", "/library", "/b/family-drive/Photos", "/v/family-drive/Photos/a.jpg", "/albums", "/albums/3", "/memories", "/photos", "/photos/search", "/starred", "/settings"];
const titles = (path: string) => shortcutGroups(path).map((g) => g.title);
const field = { closest: () => ({}) };
const plain = { closest: () => null };

describe("the list of keyboard shortcuts", () => {
  it("shows the page's own keys first, then the ones that work everywhere", () => {
    expect(titles("/b/family-drive/Photos")).toEqual(["Library", "Everywhere"]);
    expect(titles("/library")).toEqual(["Library", "Everywhere"]);
    expect(titles("/v/family-drive/Photos/a.jpg")).toEqual(["File viewer", "Everywhere"]);
    expect(titles("/albums/3")).toEqual(["Album", "Everywhere"]);
    expect(titles("/memories")).toEqual(["Memories", "Everywhere"]);
    expect(titles("/photos/search")).toEqual(["Photos", "Everywhere"]);
    expect(titles("/starred")).toEqual(["Starred", "Everywhere"]);
  });

  it("shows only the everywhere keys on a page with none of its own", () => {
    expect(titles("/home")).toEqual(["Everywhere"]);
    expect(titles("/albums")).toEqual(["Everywhere"]);
    expect(titles("/settings")).toEqual(["Everywhere"]);
  });

  it("gives every shortcut plain words and at least one key, with no repeats in a group", () => {
    for (const path of PATHS) {
      for (const group of shortcutGroups(path)) {
        expect(group.items.length).toBeGreaterThan(0);
        expect(new Set(group.items.map((i) => i.does)).size).toBe(group.items.length);
        for (const item of group.items) {
          expect(item.does).toMatch(/^[A-Z][a-z]/);
          expect(item.keys.length).toBeGreaterThan(0);
          for (const combo of item.keys) expect(combo.every((k) => k.length > 0)).toBe(true);
        }
      }
    }
  });

  it("lists the keys the handlers really use", () => {
    const all = (path: string) => shortcutGroups(path).flatMap((g) => g.items.flatMap((i) => i.keys));
    expect(all("/library")).toContainEqual([MOD, KEYS.palette]);
    expect(all("/library")).toContainEqual([MOD, KEYS.selectAll]);
    expect(all("/library")).toContainEqual([KEYS.rename]);
    expect(all("/library")).toContainEqual([KEYS.star]);
    expect(all("/v/a/b.jpg")).toContainEqual([KEYS.prev]);
    expect(all("/v/a/b.jpg")).toContainEqual([KEYS.next]);
    expect(all("/home")).toContainEqual([KEYS.help]);
  });
});

describe("keys that need a right the person may not have", () => {
  const does = (path: string, can: { change: boolean; arrange: boolean }) => shortcutGroups(path, can).flatMap((g) => g.items.map((i) => i.does));

  it("leaves out renaming where the person can only look", () => {
    const looking = does("/b/family-drive/Photos", { change: false, arrange: false });
    expect(looking).not.toContain("Rename the file or folder in focus");
    expect(looking).toContain("Select a run of files");
    expect(looking).toContain("Star or unstar the file or folder in focus");
    expect(does("/b/family-drive/Photos", { change: true, arrange: false })).toContain("Rename the file or folder in focus");
  });

  it("leaves out saving and cropping in the viewer where the file can only be looked at", () => {
    const looking = does("/v/family-drive/Documents/notes.md", { change: false, arrange: false });
    expect(looking).not.toContain("Save a text file you are editing");
    expect(looking).not.toContain("Move the crop area while cropping");
    expect(looking).not.toContain("Resize the crop area");
    expect(looking).toContain("Next file");
    expect(looking).toContain("Star or unstar this file");
    expect(does("/v/family-drive/Documents/notes.md", { change: true, arrange: false })).toContain("Save a text file you are editing");
  });

  it("leaves out arranging in an album that belongs to someone else, and keeps the slideshow keys", () => {
    const member = does("/albums/3", { change: false, arrange: false });
    expect(member).not.toContain("Pick up or drop a photo while arranging");
    expect(member).not.toContain("Move the photo you picked up");
    expect(member).not.toContain("Put it back where it was");
    expect(member).toContain("Next photo");
    expect(does("/albums/3", { change: false, arrange: true })).toContain("Pick up or drop a photo while arranging");
  });

  it("goes by what the page says, and until then lets an owner do everything and a guest nothing extra", () => {
    expect(abilities("owner", {})).toEqual({ change: true, arrange: true });
    expect(abilities("guest", {})).toEqual({ change: false, arrange: false });
    expect(abilities("guest", { change: true })).toEqual({ change: true, arrange: false });
    expect(abilities("owner", { change: false, arrange: false })).toEqual({ change: false, arrange: false });
  });
});

describe("how a key is shown and read out", () => {
  it("uses the Command key on Apple devices and Ctrl elsewhere", () => {
    expect(isApple("MacIntel")).toBe(true);
    expect(isApple("iPhone")).toBe(true);
    expect(isApple("Win32")).toBe(false);
    expect(isApple("Linux x86_64")).toBe(false);
    expect(keyCap(MOD, true)).toBe("⌘");
    expect(keyCap(MOD, false)).toBe("Ctrl");
  });

  it("shows letters in capitals and arrows as arrows", () => {
    expect(keyCap("k", false)).toBe("K");
    expect(keyCap("ArrowLeft", false)).toBe("←");
    expect(keyCap("Escape", true)).toBe("Esc");
    expect(keyCap(" ", true)).toBe("Space");
    expect(keyCap("F2", true)).toBe("F2");
  });

  it("reads keys out in words", () => {
    expect(spokenKeys([[MOD, "k"]], true)).toBe("Command plus K");
    expect(spokenKeys([[MOD, "k"]], false)).toBe("Control plus K");
    expect(spokenKeys([["Shift", CLICK]], false)).toBe("Shift plus click");
    expect(spokenKeys([[" "], ["k"]], false)).toBe("Space, or K");
    expect(spokenKeys([["?"]], false)).toBe("Question mark");
  });
});

describe("when the question mark opens the list", () => {
  it("opens on a plain question mark, which needs Shift on most keyboards", () => {
    expect(asksForShortcuts({ key: "?", target: plain })).toBe(true);
    expect(asksForShortcuts({ key: "?", target: null })).toBe(true);
  });

  it("stays shut while typing, with Ctrl, Command or Alt held, on a held key, or when something else took the key", () => {
    expect(asksForShortcuts({ key: "?", target: field })).toBe(false);
    expect(asksForShortcuts({ key: "?", ctrlKey: true, target: plain })).toBe(false);
    expect(asksForShortcuts({ key: "?", metaKey: true, target: plain })).toBe(false);
    expect(asksForShortcuts({ key: "?", altKey: true, target: plain })).toBe(false);
    expect(asksForShortcuts({ key: "?", repeat: true, target: plain })).toBe(false);
    expect(asksForShortcuts({ key: "?", defaultPrevented: true, target: plain })).toBe(false);
    expect(asksForShortcuts({ key: "/", target: plain })).toBe(false);
  });

  it("counts text fields as typing but not tick boxes", () => {
    const asked: string[] = [];
    isTyping({ closest: (s: string) => (asked.push(s), null) });
    expect(asked[0]).toContain("textarea");
    expect(asked[0]).toContain("contenteditable");
    expect(asked[0]).toContain(":not([type='checkbox'])");
    expect(isTyping(field)).toBe(true);
    expect(isTyping(plain)).toBe(false);
    expect(isTyping(null)).toBe(false);
  });
});
