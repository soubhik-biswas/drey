import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { INSIDE_FILES, resultCount, searchStatus, waitingParts } from "@/components/search/words";

const SRC = path.join(__dirname, "..", "src");
const read = (file: string) => fs.readFileSync(path.join(SRC, file), "utf8");

describe("search wording", () => {
  it("counts results in the singular and the plural", () => {
    expect(resultCount(1)).toBe("1 result");
    expect(resultCount(2)).toBe("2 results");
    expect(resultCount(1686)).toBe("1,686 results");
  });

  it("has one line for each state of a search", () => {
    expect(searchStatus({ q: "  ", failed: false, searching: false, count: 0 })).toBe("");
    expect(searchStatus({ q: "goa", failed: true, searching: false, count: 0 })).toBe("");
    expect(searchStatus({ q: "goa", failed: false, searching: true, count: 0 })).toBe("Searching");
    expect(searchStatus({ q: "goa", failed: false, searching: false, count: 1 })).toBe("1 result");
    expect(searchStatus({ q: " goa ", failed: false, searching: false, count: 0 })).toBe("Nothing matches “goa”");
  });

  it("writes the count on the page once and speaks it once", () => {
    const page = read("app/(app)/search/page.tsx");
    expect(page.match(/resultCount\(/g)).toHaveLength(1);
    expect(page).toMatch(/useSaidOnce\(searchStatus\(/);
    expect(page).not.toMatch(/"results?"/);
  });

  it("points at the switch that turns on searching inside files, by its real name", () => {
    const addons = read("app/(app)/(owner)/settings/addons/page.tsx");
    const [route, anchor] = INSIDE_FILES.href.split("#");
    expect(fs.existsSync(path.join(SRC, "app/(app)/(owner)/settings", route.replace("/settings/", ""), "page.tsx"))).toBe(true);
    expect(addons).toContain(`id="${anchor}"`);
    expect(addons).toContain('label="Read documents"');
    expect(addons).toContain('title="Add-ons"');
    expect(INSIDE_FILES.label).toContain("Read documents");
    expect(INSIDE_FILES.label).toContain("Add-ons");
    expect(read("app/(app)/search/page.tsx")).not.toContain("turn on Search in Settings");
  });

  it("waits in the shape of what the chosen type can bring back", () => {
    expect(waitingParts("")).toEqual(["photos", "names"]);
    expect(waitingParts("image")).toEqual(["photos"]);
    expect(waitingParts("video")).toEqual(["photos"]);
    expect(waitingParts("audio")).toEqual(["names"]);
    expect(waitingParts("archive")).toEqual(["names"]);
    for (const kind of ["pdf", "text", "document"]) expect(waitingParts(kind), kind).toEqual(["names", "inside"]);
    const page = read("app/(app)/search/page.tsx");
    expect(page).toContain("<SearchWaiting kind={kind} />");
    expect(page).not.toContain("SkeletonRows");
    const parts = read("components/search/SearchParts.tsx");
    const waiting = parts.slice(parts.indexOf("export function SearchWaiting"));
    expect(waiting).toContain('<LoadingRegion label="Searching">');
    expect(waiting).toContain("grid={PHOTO_GRID}");
    expect(waiting).toContain("grid={NAME_WAITING}");
    expect(parts).toContain('className={cn("grid", PHOTO_GRID)}');
  });
});
