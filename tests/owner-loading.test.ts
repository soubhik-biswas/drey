import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.join(__dirname, "..", "src");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");
const owner = path.join("app", "(app)", "(owner)");

function walk(dir: string): string[] {
  const at = path.join(root, dir);
  if (fs.statSync(at).isFile()) return [dir];
  return fs.readdirSync(at, { withFileTypes: true }).flatMap((e) => {
    const next = path.join(dir, e.name);
    if (e.isDirectory()) return walk(next);
    return e.name.endsWith(".tsx") ? [next] : [];
  });
}

const AREA = [
  path.join(owner, "settings"),
  path.join(owner, "people"),
  path.join(owner, "cost"),
  path.join(owner, "paused"),
  path.join(owner, "moves"),
  path.join("app", "(app)", "shared"),
  path.join("components", "settings"),
  path.join("components", "sharing"),
  path.join("components", "admin"),
  path.join("components", "cost"),
  path.join("components", "ShareDialog.tsx"),
];

describe("loading placeholders on the owner's pages", () => {
  it("no longer draws the framed rows where cards, tables or forms load", () => {
    const files = AREA.flatMap(walk);
    expect(files.length).toBeGreaterThan(40);
    expect(files.filter((file) => read(file).includes("SkeletonRows"))).toEqual([]);
  });

  it("waits with the same shape before the page starts and while it reads its data", () => {
    const pages: Record<string, string> = {
      [path.join(owner, "settings", "safety")]: "SafetySkeleton",
      [path.join(owner, "settings", "status")]: "StatusSkeleton",
      [path.join(owner, "settings", "addons")]: "AddonsSkeleton",
      [path.join(owner, "settings", "storage")]: "StorageSkeleton",
      [path.join(owner, "settings", "webhooks")]: "WebhooksSkeleton",
      [path.join(owner, "settings", "protection")]: "ProtectionSkeleton",
      [path.join(owner, "people")]: "PeopleSkeleton",
      [path.join(owner, "cost")]: "CostSkeleton",
      [path.join(owner, "paused", "[id]")]: "PausedSkeleton",
      [path.join("app", "(app)", "shared")]: "SharedSkeleton",
    };
    for (const [dir, name] of Object.entries(pages)) {
      const loading = read(path.join(dir, "loading.tsx"));
      const page = read(path.join(dir, "page.tsx"));
      expect(loading, dir).toContain(`export function ${name}(`);
      expect(loading, dir).toMatch(new RegExp(`<${name} label=\\{null\\}|<${name} label="`));
      expect(page, dir).toContain(`import { ${name} } from "./loading";`);
      expect(page, dir).toMatch(new RegExp(`<${name} label="[A-Z]`));
    }
  });

  it("gives every settings section its own loading screen", () => {
    for (const section of ["sign-in", "two-step", "email", "tokens"]) {
      expect(read(path.join(owner, "settings", section, "loading.tsx")), section).toContain(`<SettingsSectionLoading section="${section}"`);
    }
    expect(read(path.join(owner, "settings", "SettingsSections.tsx"))).toContain("<SettingsBodySkeleton section={section}");
  });

  it("keeps the pages that have a width at that width while they load", () => {
    const widths: Record<string, string> = {
      [path.join(owner, "people")]: "page-wide",
      [path.join(owner, "cost")]: "page-wide",
      [path.join(owner, "moves")]: "page-form",
      [path.join("app", "(app)", "shared")]: "page-form",
    };
    for (const [dir, width] of Object.entries(widths)) expect(read(path.join(dir, "loading.tsx")), dir).toContain(width);
  });
});

describe("controls that start work on the owner's pages", () => {
  it("shows a retry is working and ignores a second press", () => {
    const button = read(path.join("components", "settings", "RetryButton.tsx"));
    expect(button).toContain("loading={busy}");
    expect(button).toMatch(/Promise\.resolve\(onRetry\(\)\)[\s\S]*\.finally\(\(\) => setBusy\(false\)\)/);
    const users = [
      path.join(owner, "settings", "about", "page.tsx"),
      path.join(owner, "settings", "addons", "page.tsx"),
      path.join(owner, "settings", "storage", "page.tsx"),
      path.join(owner, "settings", "webhooks", "page.tsx"),
      path.join(owner, "people", "page.tsx"),
      path.join("components", "admin", "GroupsSection.tsx"),
      path.join("components", "settings", "UpdateRunner.tsx"),
      path.join("components", "notifications", "RequestList.tsx"),
      path.join("components", "requests", "RequestsTable.tsx"),
    ];
    for (const file of users) expect(read(file), file).toMatch(/action=\{(retry && )?<RetryButton onRetry=\{[a-zA-Z.]+\} \/>\}/);
  });

  it("never hands a retry a function that hides its promise", () => {
    const stray = AREA.flatMap(walk).filter((file) => /<RetryButton onRetry=\{\(\) => void /.test(read(file)));
    expect(stray).toEqual([]);
  });

  it("holds the add-on switches and tick boxes while a change saves", () => {
    const page = read(path.join(owner, "settings", "addons", "page.tsx"));
    expect(page).toContain("if (saving) return;");
    expect(page.match(/busy=\{saving\}/g)?.length).toBe(4);
    expect(page.match(/disabled=\{saving\}/g)?.length).toBe(1);
    expect(page).toContain("disabled={!!missing}");
    expect(page).toMatch(/\(d\) => \(setData\(d\), setError\(""\), setRetry\(null\)\)/);
  });

  it("holds a webhook's switch, Pause and Resume while one is changing", () => {
    const page = read(path.join(owner, "settings", "webhooks", "page.tsx"));
    expect(page).toContain('busy={busy === "toggle"}');
    expect(page).toContain("if (toggling !== null) return;");
    expect(page).toContain("loading={toggling === h.id}");
    expect(page).toContain("disabled: toggling !== null");
  });

  it("does not start a second scan while one is starting or running", () => {
    const page = read(path.join(owner, "settings", "storage", "page.tsx"));
    expect(page).toContain("const scanBusy = running || scanning;");
    expect(page).toContain("loading={scanBusy} onClick={() => startScan(false)}");
    expect(page).toContain('aria-expanded={panel === "rebuild"} disabled={scanBusy}');
    expect(page).toMatch(/value=\{b\.scanEveryMin \?\? ""\}\s+disabled=\{busy\}/);
  });
});
