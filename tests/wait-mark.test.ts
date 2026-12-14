import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.join(__dirname, "..", "src");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");
const SHARED = path.join("components", "ui", "Spinner.tsx");

function walk(dir: string): string[] {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const at = path.join(dir, e.name);
    if (e.isDirectory()) return walk(at);
    return /\.(tsx?|css)$/.test(e.name) ? [at] : [];
  });
}

describe("the waiting mark", () => {
  it("swaps the turning arc for a still hourglass when motion is reduced", () => {
    const mark = read(SHARED);
    expect(mark).toMatch(/name="loading"[^\n]*animate-spin motion-reduce:hidden/);
    expect(mark).toMatch(/name="hourglass"[^\n]*motion-safe:hidden/);
  });

  it("is the only place that turns an icon, so no button or row can show a frozen arc", () => {
    const stray = walk("")
      .filter((file) => file !== SHARED)
      .flatMap((file) =>
        read(file)
          .split("\n")
          .filter((l) => l.includes("animate-spin") || /name="loading"/.test(l))
          .map((l) => `${file}: ${l.trim()}`),
      );
    expect(stray).toEqual([]);
  });

  it("is what buttons, icon buttons and messages show while they work", () => {
    for (const file of ["Button.tsx", "IconButton.tsx", "Toast.tsx"]) expect(read(path.join("components", "ui", file)), file).toContain("<WaitMark ");
  });
});
