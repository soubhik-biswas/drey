import { describe, expect, it } from "vitest";
import { badgeFor, coverKind } from "@/components/library/folder-cover";

describe("what a folder card draws", () => {
  it("puts an emoji first, then photos, then a plain colour, then the kinds of file inside", () => {
    expect(coverKind({ covers: ["a.jpg"], kinds: [], look: { emoji: "🧾", color: "manage" } })).toBe("emoji");
    expect(coverKind({ covers: ["a.jpg"], kinds: [], look: { color: "photos" } })).toBe("photos");
    expect(coverKind({ covers: [], kinds: ["pdf"], look: { color: "photos" } })).toBe("tint");
    expect(coverKind({ covers: [], kinds: ["pdf"], look: {} })).toBe("kinds");
    expect(coverKind({ covers: [], kinds: [] })).toBe("plain");
    expect(coverKind({})).toBe("plain");
  });

  it("falls back when every photo failed to load", () => {
    expect(coverKind({ covers: ["a.jpg", "b.jpg"], kinds: [], look: {} }, 0)).toBe("plain");
  });

  it("turns the kinds the listing sends into file badges", () => {
    expect(["image", "video", "audio", "pdf", "text", "archive", "document", "other"].map(badgeFor)).toEqual(["image", "video", "audio", "pdf", "text", "archive", "doc", "file"]);
    expect(badgeFor("something new")).toBe("file");
  });
});
