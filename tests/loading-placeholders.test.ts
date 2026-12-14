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
