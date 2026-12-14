import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { plural } from "@/client/format";

describe("counting words", () => {
  it("uses the single word for one and the many word for the rest", () => {
    expect(plural(1, "file")).toBe("1 file");
    expect(plural(0, "file")).toBe("0 files");
    expect(plural(9, "file")).toBe("9 files");
    expect(plural(1, "match", "matches")).toBe("1 match");
    expect(plural(2, "match", "matches")).toBe("2 matches");
  });

  it("groups thousands the same way on every device", () => {
    expect(plural(5579, "file")).toBe("5,579 files");
  });

  it("never leaves the grouping of a number to the device's own language", () => {
    const root = path.join(__dirname, "..", "src");
    const walk = (dir: string): string[] =>
      fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
        const at = path.join(dir, e.name);
        if (e.isDirectory()) return walk(at);
        return /\.tsx?$/.test(e.name) ? [at] : [];
      });
    const loose = walk(".").flatMap((file) =>
      fs
        .readFileSync(path.join(root, file), "utf8")
        .split("\n")
        .filter((line) => /\.toLocaleString\((?!"en-GB")/.test(line))
        .map((line) => `${file}: ${line.trim()}`),
    );
    expect(loose).toEqual([]);
  });
});
