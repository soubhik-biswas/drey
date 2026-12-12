import { describe, expect, it } from "vitest";
import { splitName } from "@/components/ui/middle-ellipsis";

describe("shortening a long file name in the middle", () => {
  it("keeps the space between words when the cut falls on it", () => {
    const parts = splitName("Read me first.md");
    expect(parts).toEqual(["Read me", " first.md"]);
    expect(parts!.join("")).toBe("Read me first.md");
  });

  it("leaves short names whole and keeps the ending of long ones", () => {
    expect(splitName("Notes.txt")).toBeNull();
    expect(splitName("2026-10-02 Mandarmani shoot final.jpeg")).toEqual(["2026-10-02 Mandarmani shoot fi", "nal.jpeg"]);
  });
});
