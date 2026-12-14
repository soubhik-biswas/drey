import { describe, expect, it } from "vitest";
import { albumNameProblem, countLabel, staysSentence } from "@/components/albums/types";

describe("album wording", () => {
  it("says what happens to one file in the singular", () => {
    expect(staysSentence({ photos: 1, videos: 0 })).toBe("The photo stays in its folder.");
    expect(staysSentence({ photos: 0, videos: 1 })).toBe("The video stays in its folder.");
  });

  it("says what happens to several files in the plural", () => {
    expect(staysSentence({ photos: 12, videos: 0 })).toBe("The 12 photos stay in their folders.");
    expect(staysSentence({ photos: 0, videos: 3 })).toBe("The 3 videos stay in their folders.");
    expect(staysSentence({ photos: 1, videos: 1 })).toBe("The 1 photo and 1 video stay in their folders.");
    expect(staysSentence({ photos: 1204, videos: 2 })).toBe("The 1,204 photos and 2 videos stay in their folders.");
  });

  it("says nothing about files for an empty album", () => {
    expect(staysSentence({ photos: 0, videos: 0 })).toBe("");
  });

  it("still counts an album the same way on its card", () => {
    expect(countLabel({ photos: 0, videos: 0 })).toBe("Empty");
    expect(countLabel({ photos: 1, videos: 0 })).toBe("1 photo");
    expect(countLabel({ photos: 1204, videos: 2 })).toBe("1,204 photos · 2 videos");
  });

  it("asks for a name when the box is empty or only spaces", () => {
    expect(albumNameProblem("")).toBe("Give the album a name.");
    expect(albumNameProblem("   ")).toBe("Give the album a name.");
    expect(albumNameProblem("Goa 2026")).toBeNull();
  });
});
