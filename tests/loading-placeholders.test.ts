import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.join(__dirname, "..", "src");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

function walk(dir: string): string[] {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const at = path.join(dir, e.name);
    if (e.isDirectory()) return walk(at);
    return e.name.endsWith(".tsx") ? [at] : [];
  });
}

describe("loading placeholders for file requests and notifications", () => {
  it("no longer draws the old framed rows in either place", () => {
    const files = [...walk("components/requests"), ...walk("components/notifications"), ...walk(path.join("app", "(app)", "notifications"))];
    expect(files.length).toBeGreaterThan(5);
    expect(files.filter((file) => read(file).includes("SkeletonRows"))).toEqual([]);
  });

  it("stands in for the file requests table with the table's own columns", () => {
    const table = read("components/requests/RequestsTable.tsx");
    expect(table).toMatch(/<TableSkeleton\s+label="Loading file requests"[^>]*grid=\{GRID\}/);
  });

  it("stands in for notifications and access requests with rows shaped like the list", () => {
    expect(read("components/notifications/NotificationList.tsx")).toMatch(/<ListSkeleton [^>]*heading label="Loading notifications"/);
    expect(read("components/notifications/RequestList.tsx")).toMatch(/<ListSkeleton [^>]*label="Loading requests"/);
    expect(read("components/requests/RequestForm.tsx")).toMatch(/<ListSkeleton [^>]*label="Loading requests"/);
  });

  it("names the notification settings placeholders so they are not read as empty", () => {
    for (const file of ["FolderOverrides.tsx", "NotificationPrefs.tsx"]) {
      const text = read(path.join("components", "notifications", file));
      expect(text, file).toMatch(/<LoadingRegion label="Loading [a-z ]+settings"/);
      expect(text, file).not.toContain('aria-busy="true" aria-label');
    }
  });

  it("says it is loading once per placeholder, through the shared region", () => {
    const shared = read("components/ui/Loading.tsx");
    const list = shared.slice(shared.indexOf("export function ListSkeleton"), shared.indexOf("export function FormSkeleton"));
    expect(list).toContain("<LoadingRegion label={label}");
    expect(read(path.join("app", "(app)", "notifications", "loading.tsx"))).toMatch(/<ListSkeleton [^>]*label=\{null\}/);
  });
});

describe("loading states a screen reader can hear", () => {
  it("never labels a waiting area with an attribute alone, which is read as nothing", () => {
    const stray = walk("").flatMap((file) =>
      read(file)
        .split("\n")
        .filter((l) => /role="status"[^>]*aria-label=|aria-label=[^>]*role="status"|aria-busy="true"[^>]*aria-label=/.test(l))
        .map((l) => `${file}: ${l.trim()}`),
    );
    expect(stray).toEqual([]);
  });

  it("says what is loading in the folder picker and in each storage panel", () => {
    const expected: Record<string, string> = {
      "components/sharing/FolderChoice.tsx": "Loading folders",
      "components/storage/StorageSheet.tsx": "Working out the cost",
      "components/storage/RuleView.tsx": "Loading the rule",
      "components/storage/LockDialog.tsx": "Checking the lock",
      "components/storage/BringBackDialog.tsx": "Checking the file",
      "components/storage/FolderBringBackDialog.tsx": "Checking the folder",
      "components/storage/PendingMoves.tsx": "Loading pending moves",
    };
    for (const [file, label] of Object.entries(expected)) expect(read(file), file).toContain(`<LoadingRegion label="${label}"`);
  });

  it("puts the words in the page, where the shared region speaks them after a short wait", () => {
    const region = read("components/ui/Loading.tsx");
    expect(region).toMatch(/<div role="status"[^>]*>\s*<LoadingLabel label=\{label\} \/>/);
    expect(read("components/ui/Skeleton.tsx")).toMatch(/<span className="sr-only">\{said \? label : ""\}<\/span>/);
  });
});


describe("loading placeholders on the account page", () => {
  it("stand in for devices and two-step sign-in with rows shaped like the ones that load", () => {
    for (const [file, label] of [
      ["components/account/Devices.tsx", "Loading your devices"],
      ["components/account/TwoStepCard.tsx", "Loading two-step sign-in"],
    ]) {
      const src = read(file);
      expect(src, file).toMatch(new RegExp(`<ListSkeleton rows=\\{\\d\\} action mark="size-9 rounded-\\[9px\\]" row="py-3" label="${label}"`));
      expect(src, file).not.toMatch(/SkeletonRows|aria-busy="true"/);
    }
  });

  it("keeps the two-step heading the same before and after it loads", () => {
    expect(read("components/account/TwoStepCard.tsx").match(/<CardHeader title=\{title\} description=\{ABOUT\} \/>/g)).toHaveLength(2);
  });
});
