import { describe, expect, it } from "vitest";
import { smallerCopy } from "@/components/viewer/detail";

const LIMIT = 2048;

describe("saying a picture is a resized copy", () => {
  it("says so when the file has more pixels than what is on screen", () => {
    expect(smallerCopy({ w: 2048, h: 1365 }, { width: 6000, height: 4000 }, LIMIT)).toBe(true);
    expect(smallerCopy({ w: 1365, h: 2048 }, { width: 6000, height: 4000 }, LIMIT)).toBe(true);
  });

  it("stays quiet for a small picture shown at its own size", () => {
    expect(smallerCopy({ w: 640, h: 480 }, { width: 640, height: 480 }, LIMIT)).toBe(false);
    expect(smallerCopy({ w: 480, h: 640 }, { width: 640, height: 480 }, LIMIT)).toBe(false);
    expect(smallerCopy({ w: 2048, h: 2048 }, { width: 2048, height: 2048 }, LIMIT)).toBe(false);
  });

  it("goes by the limit when the file's own size was never recorded", () => {
    expect(smallerCopy({ w: 800, h: 600 }, null, LIMIT)).toBe(false);
    expect(smallerCopy({ w: 800, h: 600 }, { width: null, height: null }, LIMIT)).toBe(false);
    expect(smallerCopy({ w: 2048, h: 1536 }, null, LIMIT)).toBe(true);
  });
});
