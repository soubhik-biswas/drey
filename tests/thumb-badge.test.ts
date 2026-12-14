import { describe, expect, it } from "vitest";
import { thumbNeedsBadge } from "@/components/library/util";

describe("the file-type badge on a thumbnail", () => {
  it("marks videos and documents that show a picture", () => {
    expect(thumbNeedsBadge("video", true)).toBe(true);
    expect(thumbNeedsBadge("pdf", true)).toBe(true);
    expect(thumbNeedsBadge("doc", true)).toBe(true);
  });

  it("leaves photos alone, and tiles that already show a badge instead of a picture", () => {
    expect(thumbNeedsBadge("image", true)).toBe(false);
    expect(thumbNeedsBadge("video", false)).toBe(false);
    expect(thumbNeedsBadge("file", false)).toBe(false);
  });
});
