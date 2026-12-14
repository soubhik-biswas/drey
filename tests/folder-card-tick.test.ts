import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { selectBoxClass } from "@/components/library/ListView";

const source = fs.readFileSync(path.join(__dirname, "..", "src", "components", "library", "GridView.tsx"), "utf8");
const folders = source.slice(source.indexOf('aria-label="Folders"'), source.indexOf('aria-label="Files"'));
const tick = folders.match(/<span className=\{cn\("([^"]+)", selectBoxClass\(on, any\)\)\}>\s*<Checkbox ([^\n]*?)\/>/);

describe("the tick box on a folder card", () => {
  it("sits on the cover's corner and takes no room in the row", () => {
    expect(tick, "tick box wrapper").not.toBeNull();
    expect(tick![1].split(" ")).toEqual(expect.arrayContaining(["absolute", "z-1"]));
    expect(folders).toMatch(/"group relative flex /);
  });

  it("wears the dark glass, since it can land on a photo", () => {
    expect(tick![2]).toMatch(/\bonPhoto\b/);
  });

  it("comes before the folder link, so the keyboard reaches it first", () => {
    expect(folders.indexOf("<Checkbox onPhoto")).toBeLessThan(folders.indexOf("<Link href={links.folder"));
  });

  it("stays hidden until the card is hovered, focused, touched or anything is selected", () => {
    const idle = selectBoxClass(false, false).split(" ");
    expect(idle).toEqual(expect.arrayContaining(["opacity-0", "group-hover:opacity-100", "focus-within:opacity-100", "pointer-coarse:opacity-100"]));
    expect(selectBoxClass(true, true).split(" ")).toContain("opacity-100");
    expect(selectBoxClass(false, true).split(" ")).toContain("opacity-100");
    expect(selectBoxClass(false, true).split(" ")).not.toContain("opacity-0");
  });
});
