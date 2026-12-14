import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("how a time zone is named on screen", () => {
  it("goes through the shared label, never the raw zone id", () => {
    const raw = sources(join(__dirname, "../src/components")).filter((path) => {
      const text = readFileSync(path, "utf8");
      return /resolvedOptions\(\)\.timeZone/.test(text) || /Times are in \{timeZone/.test(text) || /[tT]imeZone\.replace\(\/_\/g/.test(text);
    });
    expect(raw).toEqual([]);
  });
});
