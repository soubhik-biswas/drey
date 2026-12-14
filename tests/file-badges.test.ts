import { describe, expect, it } from "vitest";
import { BADGE_TONE, KIND_INK, badgeKind, fileKind, kindIcon, typeLabel, type BadgeKind } from "@/components/ui/file-kind";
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
    for (const kind of kinds) expect(BADGE_TONE[kind]).toMatch(/^bg-[a-z-]+-tint text-[a-z-]+$/);
    const hues = new Set(kinds.filter((k) => k !== "folder").map((k) => BADGE_TONE[k]));
    expect(hues.size).toBe(6);
  });

  it("tells the kinds apart by shape, not only by colour", () => {
    const shapes = (["image", "video", "audio", "archive", "file", "folder", "doc"] as const).map((k) => kindIcon[k]);
    expect(new Set(shapes).size).toBe(shapes.length);
    for (const shape of shapes) expect(iconNames).toContain(shape);
  });

  it("knows camera originals and older video files by their endings", () => {
    for (const name of ["_DSC0412.NEF", "IMG_1.CR3", "A7.ARW", "x.raf", "x.orf", "x.rw2"]) expect(badgeFor(name)).toBe("photo");
    for (const name of ["tape.mpg", "tape.mpeg", "clip.wmv"]) expect(badgeFor(name)).toBe("video");
  });

  it("writes the type beside the size in the badge's own colour", () => {
    expect(typeLabel("_DSC0412.jpg")).toBe("JPG");
    expect(typeLabel("Tickets.PDF")).toBe("PDF");
    expect(typeLabel("backup.tar.gz")).toBe("GZ");
    expect(typeLabel("no ending")).toBe("");
    expect(typeLabel(".hidden")).toBe("");
    expect(typeLabel("notes.backup-2026")).toBe("");
    expect(typeLabel("ছবি.jpeg")).toBe("JPEG");
    expect(BADGE_TONE.video).toContain(KIND_INK.video);
    expect(KIND_INK.video).toMatch(/^text-[a-z-]+$/);
  });
});
