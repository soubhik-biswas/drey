import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dialogAction, dialogStatus } from "@/components/library/move-dialog";

describe("the move and copy dialog", () => {
  it("offers only the action that was chosen", () => {
    expect(dialogAction("copy", true, true)).toBe("copy");
    expect(dialogAction("move", true, true)).toBe("move");
    expect(dialogAction("move", true, false)).toBe("move");
  });

  it("falls back to copying only where moving is not allowed, and to nothing where neither is", () => {
    expect(dialogAction("move", false, true)).toBe("copy");
    expect(dialogAction("copy", true, false)).toBeNull();
    expect(dialogAction("move", false, false)).toBeNull();
  });

  it("draws one action button, never a greyed-out second one", () => {
    const source = readFileSync(`${process.cwd()}/src/components/library/ActionPanels.tsx`, "utf8");
    expect(source).toContain('{action === "move" && (');
    expect(source).not.toContain("{!copying && copyButton}");
    expect(source.match(/Move here/g)).toHaveLength(1);
    expect(source.match(/Copy here/g)).toHaveLength(1);
  });

  it("says what is in the way in the singular or the plural", () => {
    expect(dialogStatus("move", 1, { inside: false, same: true })).toBe("It's already here. Pick another folder.");
    expect(dialogStatus("move", 3, { inside: false, same: true })).toBe("They're already here. Pick another folder.");
    expect(dialogStatus("move", 1, { inside: true, same: true })).toContain("can't go inside itself");
    expect(dialogStatus("copy", 1, { inside: false, same: true })).toContain("Copies stay inside your storage");
    expect(dialogStatus("move", 2, { inside: false, same: false })).toContain("removes the original");
    expect(dialogStatus("move", 2, { inside: false, same: true })).not.toContain("copy them here");
  });
});
