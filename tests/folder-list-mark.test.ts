import { describe, expect, it } from "vitest";
import { FOLDER_TINT, folderMark } from "@/components/library/folder-cover";
import type { FolderColor } from "@/components/library/types";

describe("what a folder shows in a list row", () => {
  it("keeps the plain blue folder when nothing was chosen", () => {
    expect(folderMark(undefined)).toEqual({ tint: FOLDER_TINT.files, emoji: null });
    expect(folderMark({})).toEqual({ tint: FOLDER_TINT.files, emoji: null });
  });

  it("wears the chosen colour and keeps the folder glyph", () => {
    expect(folderMark({ color: "sharing" })).toEqual({ tint: FOLDER_TINT.sharing, emoji: null });
  });

  it("shows the emoji in place of the glyph, on the chosen colour", () => {
    expect(folderMark({ emoji: "🏠" })).toEqual({ tint: FOLDER_TINT.files, emoji: "🏠" });
    expect(folderMark({ color: "manage", emoji: "🧾" })).toEqual({ tint: FOLDER_TINT.manage, emoji: "🧾" });
    expect(folderMark({ color: "photos", emoji: "" }).emoji).toBeNull();
  });

  it("gives each colour a fill and an icon colour of the same hue, all different", () => {
    const colors: FolderColor[] = ["files", "photos", "sharing", "protect", "manage"];
    for (const c of colors) expect(FOLDER_TINT[c]).toBe(`bg-group-${c}-tint text-group-${c}`);
    expect(new Set(colors.map((c) => FOLDER_TINT[c])).size).toBe(colors.length);
  });
});
