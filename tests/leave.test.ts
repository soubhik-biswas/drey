import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LEAVE_MS, presenceStep, type Presence } from "@/client/leave";

const root = path.join(__dirname, "..", "src");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

function walk(dir: string, ends: RegExp): string[] {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const at = path.join(dir, e.name);
    if (e.isDirectory()) return walk(at, ends);
    return ends.test(e.name) ? [at] : [];
  });
}

const never = () => false;
const always = () => true;
const shown: Presence = { shown: true, leaving: false };

describe("leaving the screen", () => {
  it("starts a leave when something is hidden, and ends it if it is shown again", () => {
    const hiding = presenceStep(shown, false, never);
    expect(hiding).toEqual({ shown: false, leaving: true });
    expect(presenceStep(hiding, true, never)).toEqual({ shown: true, leaving: false });
  });

  it("changes nothing while it stays shown or stays hidden", () => {
    expect(presenceStep(shown, true, never)).toBe(shown);
    const hiding = presenceStep(shown, false, never);
    expect(presenceStep(hiding, false, never)).toBe(hiding);
  });

  it("goes at once, with no leave, when motion is reduced or something else takes its place", () => {
    expect(presenceStep(shown, false, always)).toEqual({ shown: false, leaving: false });
  });

  it("only asks about skipping at the moment something is hidden", () => {
    let asked = 0;
    const count = () => (asked++, false);
    presenceStep(shown, true, count);
    presenceStep({ shown: false, leaving: false }, true, count);
    expect(asked).toBe(0);
    presenceStep(shown, false, count);
    expect(asked).toBe(1);
  });
});

describe("leave motion rules", () => {
  const css = read("app/globals.css");
  const tokens = read("styles/tokens.css");
  const token = (name: string) => parseFloat(tokens.match(new RegExp(`--duration-${name}:\\s*([\\d.]+)ms;`))?.[1] ?? "NaN");

  it("leaves faster than it arrives, on the exit curve", () => {
    expect(css).toContain("--animate-leave: leave-out var(--duration-instant) var(--ease-exit) both;");
    expect(css).toContain("--animate-rise-in: rise-in var(--duration-base) var(--ease-drey) both;");
    expect(token("instant")).toBeLessThan(token("base"));
    expect(token("instant")).toBeGreaterThanOrEqual(120);
    expect(token("instant")).toBeLessThanOrEqual(160);
  });

  it("takes things off the page exactly when the leave ends", () => {
    expect(LEAVE_MS).toBe(token("instant"));
  });

  it("moves only opacity and transform", () => {
    const frames = css.match(/@keyframes leave-out \{\s*to \{([^}]*)\}/)?.[1] ?? "";
    const props = [...frames.matchAll(/([a-z-]+):/g)].map((m) => m[1]).sort();
    expect(props).toEqual(["opacity", "transform"]);
  });

  it("plays no leave anywhere when reduced motion is on", () => {
    const uses = [...walk("components", /\.tsx$/), ...walk("app", /\.tsx$/)].flatMap((file) =>
      [...read(file).matchAll(/\S*animate-leave\b/g)].map((m) => `${file}: ${m[0]}`),
    );
    expect(uses.length).toBeGreaterThanOrEqual(3);
    for (const use of uses) expect(use).toMatch(/: motion-safe:(group-)?data-\[leaving\](\/leave)?:animate-leave$/);
    expect(read("components/ui/Leave.tsx")).toContain("() => cut || reducedMotion()");
  });

  it("makes whatever is leaving unclickable and unfocusable until it is gone", () => {
    const marked = walk("components", /\.tsx$/).filter((file) => read(file).includes("data-leaving="));
    expect(marked.sort()).toEqual(["components/UploadPanel.tsx", "components/ui/Leave.tsx"]);
    for (const file of marked) expect(read(file), file).toMatch(/data-leaving=\{leaving \? "" : undefined\}\s+inert=\{leaving\}/);
  });

  it("lets the bottom bars on Photos, albums and Clean up leave, like the Library's", () => {
    const bars = [...walk("components", /\.tsx$/), ...walk("app", /\.tsx$/)].flatMap((file) =>
      read(file)
        .split("\n")
        .filter((line) => /className="fixed [^"]*bottom-\[calc\(var\(--bottombar-(height|space,0px)\)/.test(line))
        .map((line) => ({ file, leaves: line.includes("motion-safe:group-data-[leaving]/leave:animate-leave") })),
    );
    // The arranging bar belongs to a whole mode, which swaps the grid under it.
    const stays = ["components/albums/ArrangeGrid.tsx"];
    expect(bars.filter((b) => !b.leaves).map((b) => b.file)).toEqual(stays);
    expect(bars.filter((b) => b.leaves).map((b) => b.file).sort()).toEqual([
      "app/(app)/(owner)/cleanup/page.tsx",
      "components/albums/AlbumPage.tsx",
      "components/library/SelectionBar.tsx",
      "components/photos/PhotoSelection.tsx",
    ]);
    for (const page of ["app/(app)/photos/page.tsx", "app/(app)/photos/search/page.tsx"]) {
      expect(read(page), page).toMatch(/<Leave show=\{sel\.selecting\}>\s*<PhotoSelectBar /);
    }
  });

  it("puts every panel and bar that comes and goes on those pages inside a leave", () => {
    const pages = ["app/(app)/(owner)/cleanup/page.tsx", "app/(app)/photos/search/page.tsx", "components/albums/AlbumPage.tsx", "components/albums/AlbumsList.tsx"];
    const opens = /(<Leave[^>]*>)?\s*\{[^\n{}]*&& \(\s*<(InlinePanel|AlbumSharePanel|ContributeUploader|div\s+role="region")/g;
    for (const page of pages) {
      const found = [...read(page).matchAll(opens)];
      expect(found.length, page).toBeGreaterThan(0);
      for (const m of found) expect(m[1], `${page}: ${m[2]}`).toBeDefined();
    }
  });
});
