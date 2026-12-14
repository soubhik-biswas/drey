import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..", "src");
const APP = join(SRC, "app", "(app)");

function pageFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? pageFiles(join(dir, e.name)) : e.name.endsWith(".tsx") ? [join(dir, e.name)] : []));
}

const CENTRED = /mx-auto[^"'`]*max-w-|max-w-[^"'`]*mx-auto/;

const WIDTH: Record<string, "page-wide" | "page-form"> = {
  "app/(app)/(owner)/activity/page.tsx": "page-wide",
  "app/(app)/(owner)/people/page.tsx": "page-wide",
  "app/(app)/(owner)/deleted/page.tsx": "page-wide",
  "app/(app)/(owner)/cost/page.tsx": "page-wide",
  "app/(app)/(owner)/access/reports/page.tsx": "page-wide",
  "app/(app)/(owner)/vault/[id]/page.tsx": "page-wide",
  "app/(app)/tags/page.tsx": "page-wide",
  "components/home/HomePage.tsx": "page-wide",
  "app/(app)/(owner)/settings/SettingsNav.tsx": "page-form",
  "app/(app)/(owner)/settings/storage/connect/page.tsx": "page-form",
  "app/(app)/(owner)/moves/page.tsx": "page-form",
  "app/(app)/(owner)/access/page.tsx": "page-form",
  "app/(app)/(owner)/access/requests/page.tsx": "page-form",
  "app/(app)/(owner)/vault/page.tsx": "page-form",
  "app/(app)/shared/page.tsx": "page-form",
  "app/(app)/notifications/page.tsx": "page-form",
  "app/(app)/backup/page.tsx": "page-form",
  "app/(app)/share-target/page.tsx": "page-form",
};

describe("page width", () => {
  const css = readFileSync(join(SRC, "app", "globals.css"), "utf8");
  const rule = (name: string) => css.match(new RegExp(`@utility ${name} \\{([^}]*)\\}`))?.[1] ?? "";

  it("has one rule for list pages and one for form pages, both starting at the left edge", () => {
    for (const name of ["page-wide", "page-form"]) {
      expect(rule(name), name).toContain("width: 100%");
      expect(rule(name), name).not.toMatch(/margin|auto/);
    }
    expect(rule("page-wide")).not.toContain("max-width");
    expect(rule("page-form")).toMatch(/max-width: \d+px/);
  });

  it("gives every page that limits its width one of the two shared rules", () => {
    for (const [file, width] of Object.entries(WIDTH)) expect(readFileSync(join(SRC, file), "utf8"), file).toContain(width);
  });

  it("lets no page centre itself, except the card that makes a vault, which stands alone like a full-page state", () => {
    const allowed = new Set(["(owner)/vault/page.tsx"]);
    const centred = [...pageFiles(APP), join(SRC, "components", "home", "HomePage.tsx")]
      .filter((f) => readFileSync(f, "utf8").split("\n").some((line) => CENTRED.test(line)))
      .map((f) => relative(APP, f))
      .filter((f) => !allowed.has(f));
    expect(centred).toEqual([]);
  });

  it("keeps the settings menu on the left edge with the form beside it", () => {
    const frame = readFileSync(join(SRC, "app", "(app)", "(owner)", "settings", "SettingsNav.tsx"), "utf8");
    expect(frame).toMatch(/className="page-wide lg:grid/);
    expect(frame).toContain('<div className="page-form">{children}</div>');
  });
});
