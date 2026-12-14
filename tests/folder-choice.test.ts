import { describe, expect, it } from "vitest";
import { choose, folderName, keepOld, nextIndex, readablePath, shareEverything, startChange, stepsOf, type FolderPick } from "@/components/sharing/folder-choice";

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

  it("reads a folder the same with or without its closing slash", () => {
    expect(stepsOf("Photos/Wedding 2026")).toEqual(stepsOf("Photos/Wedding 2026/"));
    expect(stepsOf("Photos")).toEqual([{ name: "Photos", prefix: "Photos/" }]);
    expect(readablePath("Photos/Wedding 2026")).toBe("Photos › Wedding 2026");
    expect(folderName("Photos/Wedding 2026", "family-drive")).toBe("Wedding 2026");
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

  it("has nothing to send while another folder is being looked for", () => {
    const chosen: FolderPick = choose("Photos/Goa 2026/");
    expect(chosen).toEqual({ value: "Photos/Goa 2026/", kept: "Photos/Goa 2026/", picking: false });

    const looking = startChange(chosen);
    expect(looking.value).toBeNull();
    expect(looking.picking).toBe(true);

    expect(keepOld(looking)).toEqual(chosen);
    expect(choose("Documents/")).toEqual({ value: "Documents/", kept: "Documents/", picking: false });
  });

  it("remembers the folder when switching to everything and back, even mid-change", () => {
    const chosen = choose("Photos/");
    const everything = shareEverything(startChange(chosen));
    expect(everything).toEqual({ value: "", kept: "Photos/", picking: false });
    expect(keepOld(everything).value).toBe("Photos/");
  });

  it("asks for a folder when there is none to go back to", () => {
    const none: FolderPick = { value: "", kept: "", picking: false };
    expect(keepOld(none)).toEqual({ value: null, kept: "", picking: false });
  });
});
