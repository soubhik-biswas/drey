import { describe, expect, it } from "vitest";
import { blurSaves, boxHits, boxOf, boxSelection, carriesFiles, dragState, dragWords, draggedKeys, dropPlan, endOf, namesBut, rangeBetween, renameProblem, stemEnd } from "@/components/library/handling";

const order = ["a/", "b/", "1.jpg", "2.jpg", "3.jpg", "4.jpg"];

describe("selecting a run with Shift", () => {
  it("takes everything between the last pick and this one, in the order shown, either way round", () => {
    expect(rangeBetween(order, "1.jpg", "3.jpg")).toEqual(["1.jpg", "2.jpg", "3.jpg"]);
    expect(rangeBetween(order, "3.jpg", "b/")).toEqual(["b/", "1.jpg", "2.jpg", "3.jpg"]);
  });

  it("picks just the one when nothing was picked before or the last pick is gone", () => {
    expect(rangeBetween(order, null, "2.jpg")).toEqual(["2.jpg"]);
    expect(rangeBetween(order, "gone.jpg", "2.jpg")).toEqual(["2.jpg"]);
    expect(rangeBetween(order, "1.jpg", "gone.jpg")).toEqual([]);
  });

  it("starts afresh when the last pick has since been unselected, for example by Esc", () => {
    expect(rangeBetween(order, "1.jpg", "3.jpg", new Set(["1.jpg"]))).toEqual(["1.jpg", "2.jpg", "3.jpg"]);
    expect(rangeBetween(order, "1.jpg", "3.jpg", new Set())).toEqual(["3.jpg"]);
    expect(rangeBetween(order, "1.jpg", "3.jpg", new Set(["2.jpg"]))).toEqual(["3.jpg"]);
  });

  it("starts afresh when the last pick has left the folder, even if it is still counted as selected", () => {
    expect(rangeBetween(order, "gone.jpg", "2.jpg", new Set(["gone.jpg"]))).toEqual(["2.jpg"]);
    expect(rangeBetween([], "1.jpg", "2.jpg", new Set(["1.jpg"]))).toEqual([]);
  });
});

describe("selecting with a dragged box", () => {
  const items = [
    { key: "1.jpg", box: { left: 0, top: 0, right: 100, bottom: 80 } },
    { key: "2.jpg", box: { left: 120, top: 0, right: 220, bottom: 80 } },
    { key: "3.jpg", box: { left: 0, top: 100, right: 100, bottom: 180 } },
  ];

  it("selects everything the box touches, whichever corner the drag started from", () => {
    expect(boxHits(boxOf(110, 90, 50, 40), items)).toEqual(["1.jpg"]);
    expect(boxHits(boxOf(50, 40, 130, 120), items)).toEqual(["1.jpg", "2.jpg", "3.jpg"]);
    expect(boxHits(boxOf(100, 80, 104, 84), items)).toEqual(["1.jpg"]);
  });

  it("selects nothing in the gaps", () => {
    expect(boxHits(boxOf(104, 84, 116, 96), items)).toEqual([]);
  });
});

describe("how a drag ends", () => {
  it("moves the files when the button comes up over a folder, and a box never moves anything", () => {
    expect(endOf("drop", false)).toEqual({ move: true, restore: false, hold: false });
    expect(endOf("drop", true)).toEqual({ move: false, restore: false, hold: false });
  });

  it("Esc moves nothing, gives a box its earlier selection back, and ignores the click when the button is let go", () => {
    expect(endOf("cancel", false)).toEqual({ move: false, restore: false, hold: true });
    expect(endOf("cancel", true)).toEqual({ move: false, restore: true, hold: true });
  });

  it("does the same when the window loses focus part way", () => {
    expect(endOf("blur", false)).toEqual(endOf("cancel", false));
    expect(endOf("blur", true)).toEqual(endOf("cancel", true));
  });

  it("stops without moving anything when the button came up unseen, and a box keeps what it had reached", () => {
    expect(endOf("lost", false)).toEqual({ move: false, restore: false, hold: false });
    expect(endOf("lost", true)).toEqual({ move: false, restore: false, hold: false });
  });
});

describe("what a dragged box leaves selected", () => {
  const before = ["1.jpg", "2.jpg"];

  it("replaces the selection with what it touches, or adds to it with Shift, never twice", () => {
    expect(boxSelection(before, false, ["3.jpg"])).toEqual(["3.jpg"]);
    expect(boxSelection(before, false, [])).toEqual([]);
    expect(boxSelection(before, true, ["2.jpg", "3.jpg"])).toEqual(["1.jpg", "2.jpg", "3.jpg"]);
  });

  it("gives back exactly what was selected when it is cancelled, with or without Shift", () => {
    expect(boxSelection(before, false, null)).toEqual(before);
    expect(boxSelection(before, true, null)).toEqual(before);
    expect(boxSelection([], false, null)).toEqual([]);
  });
});

describe("dragging files onto a folder", () => {
  it("drags the whole selection when the dragged one is part of it, otherwise only that one", () => {
    expect(draggedKeys("2.jpg", new Set(["1.jpg", "2.jpg"]))).toEqual(["1.jpg", "2.jpg"]);
    expect(draggedKeys("3.jpg", new Set(["1.jpg", "2.jpg"]))).toEqual(["3.jpg"]);
  });

  it("says what is being dragged", () => {
    expect(dragWords(["1.jpg"])).toBe("1 file");
    expect(dragWords(["1.jpg", "2.jpg", "3.jpg"])).toBe("3 files");
    expect(dragWords(["a/", "b/"])).toBe("2 folders");
    expect(dragWords(["a/", "1.jpg"])).toBe("2 items");
  });

  it("moves into the folder under the pointer", () => {
    expect(dropPlan(["Photos/1.jpg", "Photos/2.jpg"], "Photos/Goa/", "Photos/")).toEqual({ keys: ["Photos/1.jpg", "Photos/2.jpg"], dest: "Photos/Goa/" });
    expect(dropPlan(["Photos/1.jpg"], "", "Photos/")).toEqual({ keys: ["Photos/1.jpg"], dest: "" });
  });

  it("does nothing when dropped nowhere, where the files already are, or on one of the dragged folders", () => {
    expect(dropPlan(["Photos/1.jpg"], null, "Photos/")).toBeNull();
    expect(dropPlan(["Photos/1.jpg"], "Photos/", "Photos/")).toBeNull();
    expect(dropPlan(["Photos/Goa/", "Photos/1.jpg"], "Photos/Goa/", "Photos/")).toBeNull();
  });

  it("marks the drag as blocked only over a folder or breadcrumb that will not take it", () => {
    const over = (dest: string | null) => dragState(dest, dropPlan(["Photos/Goa/", "Photos/1.jpg"], dest, "Photos/"));
    expect(over(null)).toBe("move");
    expect(over("Photos/Holi/")).toBe("move");
    expect(over("")).toBe("move");
    expect(over("Photos/")).toBe("blocked");
    expect(over("Photos/Goa/")).toBe("blocked");
    expect(dragState("Photos/Holi/", null)).toBe("blocked");
  });

  it("never moves a folder into itself", () => {
    expect(dropPlan(["Photos/Goa/"], "Photos/Goa/Day 1/", "Photos/")).toBeNull();
    expect(dropPlan(["Photos/Goa/", "Photos/1.jpg"], "Photos/Goa/Day 1/", "Photos/")).toEqual({ keys: ["Photos/1.jpg"], dest: "Photos/Goa/Day 1/" });
  });
});

describe("dragging in from the computer", () => {
  it("lights the page for files only, not for a dragged link or text", () => {
    expect(carriesFiles(["Files"])).toBe(true);
    expect(carriesFiles(["text/uri-list", "text/plain"])).toBe(false);
    expect(carriesFiles(undefined)).toBe(false);
  });
});

describe("renaming in place", () => {
  it("selects the part before the file type, and the whole name for folders and dot files", () => {
    expect(stemEnd("Beach walk.mp4", false)).toBe(10);
    expect(stemEnd("archive.tar.gz", false)).toBe(11);
    expect(stemEnd("Goa 2026.old", true)).toBe(12);
    expect(stemEnd(".env", false)).toBe(4);
    expect(stemEnd("README", false)).toBe(6);
  });

  it("explains a name that cannot be used, in the server's words", () => {
    expect(renameProblem("   ")).toBe("Give it a name.");
    expect(renameProblem("a/b.jpg")).toBe("Names can't contain a slash.");
    expect(renameProblem("..")).toBe("That name isn't allowed.");
    expect(renameProblem("é".repeat(128))).toBe("That name is too long.");
    expect(renameProblem("Sunset.jpg")).toBeNull();
  });

  it("refuses a name that something else here already has, so nothing is overwritten", () => {
    expect(renameProblem(" Tickets.pdf ", new Set(["Tickets.pdf"]))).toBe("“Tickets.pdf” is already here. Pick another name.");
    expect(renameProblem("tickets.pdf", new Set(["Tickets.pdf"]))).toBeNull();
  });

  it("checks against the other names here, not the item's own", () => {
    const files = [
      { key: "Photos/a.jpg", name: "a.jpg" },
      { key: "Photos/b.jpg", name: "b.jpg" },
    ];
    expect([...namesBut(files, "Photos/a.jpg")]).toEqual(["b.jpg"]);
    expect(renameProblem("a.jpg", namesBut(files, "Photos/a.jpg"))).toBeNull();
    expect(renameProblem("b.jpg", namesBut(files, "Photos/a.jpg"))).not.toBeNull();
  });

  it("saves a half-typed name when the person clicks elsewhere on the page, not when the window or tab loses focus", () => {
    expect(blurSaves(true, true)).toBe(true);
    expect(blurSaves(true, false)).toBe(false);
  });

  it("never saves on a blur before the field has settled, or after Esc or Enter has already dealt with it", () => {
    expect(blurSaves(false, true)).toBe(false);
    expect(blurSaves(false, false)).toBe(false);
  });
});
