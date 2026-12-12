import { describe, expect, it } from "vitest";
import { BADGE_TONE, badgeKind, fileKind, kindIcon, type BadgeKind } from "@/components/ui/file-kind";
import { iconNames } from "@/components/ui/icon-names";

const badgeFor = (name: string) => badgeKind(fileKind(name));

describe("file-type badges", () => {
  it("sorts every file into one of six kinds, and folders into their own", () => {
    expect(badgeFor("IMG_0412.HEIC")).toBe("photo");
    expect(badgeFor("Beach walk.mp4")).toBe("video");
    expect(badgeFor("Voice note.m4a")).toBe("audio");
    for (const name of ["Tickets.pdf", "Letter.docx", "Budget.xlsx", "Talk.pptx", "notes.md", "todo.txt", "site.css"]) expect(badgeFor(name)).toBe("document");
    for (const name of ["Originals.zip", "backup.tar", "backup.tar.gz", "old.7z"]) expect(badgeFor(name)).toBe("archive");
    expect(badgeFor("installer.dmg")).toBe("other");
    expect(badgeFor("no extension")).toBe("other");
    expect(badgeFor("Goa 2026/")).toBe("folder");
  });

  it("gives every kind a fill and an icon colour of its own hue", () => {
    const kinds: BadgeKind[] = ["folder", "photo", "video", "document", "audio", "archive", "other"];
    for (const kind of kinds) expect(BADGE_TONE[kind]).toMatch(/^bg-[a-z-]+-tint! text-[a-z-]+$/);
    const hues = new Set(kinds.filter((k) => k !== "folder").map((k) => BADGE_TONE[k]));
    expect(hues.size).toBe(6);
  });

  it("tells the kinds apart by shape, not only by colour", () => {
    const shapes = (["image", "video", "audio", "archive", "file", "folder", "doc"] as const).map((k) => kindIcon[k]);
    expect(new Set(shapes).size).toBe(shapes.length);
    for (const shape of shapes) expect(iconNames).toContain(shape);
  });
});
