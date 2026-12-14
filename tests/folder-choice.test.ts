import { describe, expect, it } from "vitest";
import { folderName, nextIndex, readablePath, stepsOf } from "@/components/sharing/folder-choice";

describe("choosing a folder to share", () => {
  it("shows the chosen folder as a path people can read", () => {
    expect(readablePath("Photos/Wedding 2026/")).toBe("Photos › Wedding 2026");
    expect(readablePath("Photos/")).toBe("Photos");
    expect(readablePath("")).toBe("");
  });

  it("gives each step on the way its own place to go back to", () => {
    expect(stepsOf("Photos/Wedding 2026/")).toEqual([
      { name: "Photos", prefix: "Photos/" },
      { name: "Wedding 2026", prefix: "Photos/Wedding 2026/" },
    ]);
    expect(stepsOf("")).toEqual([]);
  });

  it("names the share after the folder, or after the storage when everything is shared", () => {
    expect(folderName("Photos/Wedding 2026/", "family-drive")).toBe("Wedding 2026");
    expect(folderName("", "family-drive")).toBe("family-drive");
  });

  it("walks the list with the arrow keys and stops at its ends", () => {
    expect(nextIndex("ArrowDown", 0, 3)).toBe(1);
    expect(nextIndex("ArrowDown", 2, 3)).toBe(2);
    expect(nextIndex("ArrowUp", 0, 3)).toBe(0);
    expect(nextIndex("End", 0, 3)).toBe(2);
    expect(nextIndex("Home", 2, 3)).toBe(0);
    expect(nextIndex("Enter", 1, 3)).toBeNull();
    expect(nextIndex("ArrowDown", -1, 0)).toBeNull();
  });
});
