import { describe, expect, it } from "vitest";
import { eachFew, fitBar, shareTarget, starChoice, starTargets, tagSpread, tagTargets, tickAll, tickState } from "@/components/library/selection-actions";

describe("the select-everything tick box", () => {
  const shown = ["a/", "b.jpg", "c.jpg"];

  it("is empty, part-filled or ticked by how much of what is shown is selected", () => {
    expect(tickState(shown, new Set())).toBe("none");
    expect(tickState(shown, new Set(["b.jpg"]))).toBe("some");
    expect(tickState(shown, new Set(shown))).toBe("all");
    expect(tickState([], new Set())).toBe("none");
  });

  it("ignores a selected item that is no longer shown", () => {
    expect(tickState(shown, new Set(["gone.jpg"]))).toBe("none");
    expect(tickState(shown, new Set([...shown, "gone.jpg"]))).toBe("all");
  });

  it("selects everything shown unless everything already is, then clears", () => {
    expect([...tickAll(shown, "none")]).toEqual(shown);
    expect([...tickAll(shown, "some")]).toEqual(shown);
    expect(tickAll(shown, "all").size).toBe(0);
  });
});

describe("what the selection bar offers", () => {
  const all = { share: true, star: true, modify: true };
  const starred = new Set(["a.jpg", "b.jpg"]);
  const isStarred = (key: string) => starred.has(key);

  it("offers Share for exactly one item, and only to someone who may share", () => {
    expect(shareTarget(["a.jpg"], all)).toBe("a.jpg");
    expect(shareTarget(["a.jpg", "b.jpg"], all)).toBeNull();
    expect(shareTarget([], all)).toBeNull();
    expect(shareTarget(["a.jpg"], { star: true, modify: true })).toBeNull();
  });

  it("says Unstar only when every selected item is starred", () => {
    expect(starChoice(["a.jpg", "b.jpg"], isStarred, all)).toBe("unstar");
    expect(starChoice(["a.jpg", "c.jpg"], isStarred, all)).toBe("star");
    expect(starChoice(["c.jpg"], isStarred, all)).toBe("star");
    expect(starChoice(["a.jpg"], isStarred, { share: true, modify: true })).toBeNull();
    expect(starChoice([], isStarred, all)).toBeNull();
  });

  it("changes only the items that are not already the way that was asked", () => {
    expect(starTargets(["a.jpg", "c.jpg", "d/"], isStarred, "star")).toEqual(["c.jpg", "d/"]);
    expect(starTargets(["a.jpg", "b.jpg"], isStarred, "unstar")).toEqual(["a.jpg", "b.jpg"]);
  });

  it("tags files only, and only for someone who may change them", () => {
    expect(tagTargets(["a.jpg", "Trips/", "b.pdf"], all)).toEqual(["a.jpg", "b.pdf"]);
    expect(tagTargets(["Trips/"], all)).toEqual([]);
    expect(tagTargets(["a.jpg"], { share: true, star: true })).toEqual([]);
  });

  it("knows whether a tag is on all, some or none of the selected files", () => {
    const tagsOf = { "a.jpg": [1, 2], "b.jpg": [2] };
    expect(tagSpread(2, ["a.jpg", "b.jpg"], tagsOf)).toBe("all");
    expect(tagSpread(1, ["a.jpg", "b.jpg"], tagsOf)).toBe("some");
    expect(tagSpread(3, ["a.jpg", "b.jpg"], tagsOf)).toBe("none");
    expect(tagSpread(1, ["a.jpg", "untagged.jpg"], tagsOf)).toBe("some");
  });
});

describe("fitting the bar on a narrow screen", () => {
  const action = (key: string, spare = false) => ({ key, spare });
  const full = [action("share"), action("download"), action("star", true), action("tag", true), action("album", true), action("move"), action("copy", true), action("rename", true), action("delete"), action("details", true)];
  const keys = (list: { key: string }[]) => list.map((a) => a.key);

  it("shows everything when there is room", () => {
    expect(fitBar(full, full.length)).toEqual({ inline: full, overflow: [] });
  });

  it("on a phone keeps the four main actions and folds the rest into More", () => {
    const { inline, overflow } = fitBar(full, 5);
    expect(keys(inline)).toEqual(["share", "download", "move", "delete"]);
    expect(keys(overflow)).toEqual(["star", "tag", "album", "copy", "rename", "details"]);
  });

  it("on a mid-width screen folds only as many as it must, from the end", () => {
    const { inline, overflow } = fitBar(full, 7);
    expect(keys(inline)).toEqual(["share", "download", "star", "tag", "move", "delete"]);
    expect(keys(overflow)).toEqual(["album", "copy", "rename", "details"]);
    expect(inline.length + 1).toBeLessThanOrEqual(7);
  });

  it("never hides a main action", () => {
    const mains = [action("a"), action("b"), action("c"), action("d"), action("e"), action("f")];
    expect(fitBar(mains, 5)).toEqual({ inline: mains, overflow: [] });
  });
});

describe("working through a large selection", () => {
  it("handles every item once and never more than a few at a time", async () => {
    const items = Array.from({ length: 23 }, (_, i) => i);
    const seen: number[] = [];
    let running = 0;
    let most = 0;
    await eachFew(items, 4, async (i) => {
      running++;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 1));
      seen.push(i);
      running--;
    });
    expect(seen.sort((a, b) => a - b)).toEqual(items);
    expect(most).toBeLessThanOrEqual(4);
  });

  it("does nothing for an empty selection", async () => {
    let calls = 0;
    await eachFew([], 4, async () => void calls++);
    expect(calls).toBe(0);
  });
});
