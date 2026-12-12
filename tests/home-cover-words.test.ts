import { describe, expect, it } from "vitest";
import { formatDay } from "@/client/format";
import { coverCaption, coverHref, coverOpen, hiddenOnPhone, stripColumns } from "@/components/home/cover";
import type { HomeCover } from "@/components/home/types";

const album: HomeCover = { kind: "album", albumId: 7, name: "Goa 2026", photos: 18, videos: 0, at: Date.UTC(2026, 9, 2, 12), pictures: [] };
const folder: HomeCover = { kind: "folder", bucketId: 1, bucketName: "family drive", prefix: "Photos/Holi 2026/", name: "Holi 2026", photos: 1, videos: 2, at: Date.UTC(2026, 2, 4, 12), pictures: [] };

describe("the words on Home's cover strip", () => {
  it("says what it is, how much is in it and the day in full", () => {
    expect(coverCaption(album, formatDay(album.at, { timeZone: "UTC" }))).toBe("Your newest album · 18 photos · Friday, 2 October 2026");
    expect(coverCaption(folder, formatDay(folder.at, { timeZone: "UTC" }))).toBe("Recently added · 1 photo · 2 videos · Wednesday, 4 March 2026");
    expect(coverCaption(album)).toBe("Your newest album · 18 photos");
  });

  it("leads to the album or the folder", () => {
    expect([coverHref(album), coverOpen(album)]).toEqual(["/albums/7", "Open album"]);
    expect([coverHref(folder), coverOpen(folder)]).toEqual(["/b/family%20drive/Photos/Holi%202026", "Open folder"]);
    expect(coverHref({ ...folder, prefix: "" })).toBe("/b/family%20drive");
  });

  it("lays out one to four pictures, and shows two of three on a phone", () => {
    expect(stripColumns(1)).toBe("grid-cols-1");
    expect(stripColumns(4)).toContain("sm:grid-cols-[2fr_1fr_1fr_1fr]");
    expect(stripColumns(9)).toBe(stripColumns(4));
    expect([0, 1, 2].map((i) => hiddenOnPhone(3, i))).toEqual([false, false, true]);
    expect(hiddenOnPhone(4, 2)).toBe(false);
  });
});
