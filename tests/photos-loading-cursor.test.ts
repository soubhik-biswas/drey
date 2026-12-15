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

const AREA = [
  ...["photos", "albums", "places", "search", "starred", "tags", "home", "cleanup", "organise"].map((d) => path.join("components", d)),
  ...["photos", "albums", "places", "memories", "search", "starred", "tags", "home", path.join("(owner)", "cleanup")].map((d) => path.join("app", "(app)", d)),
].flatMap(walk);

describe("waiting placeholders in photos, albums, tags and Clean up", () => {
  it("covers every screen in the area", () => {
    expect(AREA.length).toBeGreaterThan(60);
  });

  it("stands in for the tag and smart folder file list with the table's own columns", () => {
    const list = read("components/tags/MatchList.tsx");
    expect(list).toMatch(/<TableSkeleton\s+label="Finding files"/);
    expect(list).toContain("grid-cols-[minmax(0,1fr)_90px_110px_40px]");
    expect(list).toContain('const COLUMNS = "minmax(0,1fr) 90px 110px 40px"');
    expect(list).not.toContain("SkeletonRows");
  });

  it("stands in for the photo picker with the picker's own grid", () => {
    const picker = read("components/albums/AddPhotosDialog.tsx");
    expect(picker).toMatch(/<TileGridSkeleton label="Loading photos"[^>]*grid=\{GRID\}/);
    expect(picker).toContain('<ul className={cn("grid", GRID)}>');
  });

  it("names what is loading where a list or chips will appear, instead of a lone spinner", () => {
    const expected: Record<string, string> = {
      "components/albums/AddToAlbumDialog.tsx": "Loading albums",
      "components/tags/WherePicker.tsx": "Loading folders",
      "components/tags/TagParts.tsx": "Loading tags",
    };
    for (const [file, label] of Object.entries(expected)) expect(read(file), file).toContain(`<LoadingRegion label="${label}"`);
    expect(read("components/tags/WherePicker.tsx")).not.toContain("Spinner");
  });

  it("gives each Clean up tab a placeholder with the shape of its results", () => {
    const page = read(path.join("app", "(app)", "(owner)", "cleanup", "page.tsx"));
    const shapes = Object.fromEntries([...page.matchAll(/^  (\w+): \{ label: [^\n]*shape: "(\w+)" \},$/gm)].map((m) => [m[1], m[2]]));
    expect(shapes).toEqual({ dupes: "rows", alike: "groups", blurry: "tiles", screens: "tiles", videos: "tiles", large: "rows" });
    expect(page).toContain("<CleanupTabSkeleton shape={TAB_INFO[tab].shape} label={TAB_INFO[tab].loading} />");
    const picks = read("components/cleanup/PhotoPicks.tsx");
    const loading = read(path.join("app", "(app)", "(owner)", "cleanup", "loading.tsx"));
    const grid = /const PICK_GRID = "([^"]+)"/.exec(loading)?.[1] ?? "";
    expect(grid.split(" ").every((c) => picks.includes(c))).toBe(true);
  });

  it("says a picture is still opening in the album viewer", () => {
    const viewer = read("components/albums/AlbumViewer.tsx");
    expect(viewer).toContain("{shown !== src && <Opening />}");
    expect(viewer).toContain('{waiting && <Opening video={item.kind === "video"} />}');
    expect(viewer).toContain('<span role="status" className="wait-in ');
    expect(viewer).toContain("onLoad={() => setShown(src)}");
  });

  it("never leaves a count saying it is still working after the load failed", () => {
    expect(read("components/tags/TagView.tsx")).toContain('error ? "Couldn’t count the files" : "Counting files…"');
    expect(read("components/tags/SmartFolderEditor.tsx")).toContain('previewError ? "Couldn’t count the files" : "Counting…"');
    expect(read(path.join("app", "(app)", "photos", "search", "page.tsx"))).toContain('error ? "Search didn’t finish" : rangeBad ? "Fix the dates to search" : "Searching…"');
  });
});

describe("controls that save a change", () => {
  it("mark the album grid and its selection buttons busy while a change is saved", () => {
    const page = read("components/albums/AlbumPage.tsx");
    expect(page).toMatch(/async function run\(fn: \(\) => Promise<void>\) \{\s*setError\(""\);\s*setWorking\(true\);/);
    expect(page).toContain('"busy-dim")} aria-busy={working || undefined}');
    expect(page.match(/disabled=\{!selected\.size \|\| working\}\s*aria-busy=\{working \|\| undefined\}/g)).toHaveLength(2);
  });

  it("keep the can-add switch of an album in place while it saves, ignoring a second flip", () => {
    const panel = read("components/albums/AlbumSharePanel.tsx");
    expect(panel).toContain("<Switch checked={p.canAdd} busy={busy === p.id}");
    expect(panel).not.toMatch(/<Switch[^>]*disabled=\{busy/);
  });

  it("dim a place card while its name or visibility is saved", () => {
    const card = read("components/places/PlaceCard.tsx");
    expect(card).toContain("aria-busy={saving || undefined}");
    expect(card).toMatch(/finally \{\s*setSaving\(false\);/);
  });

  it("show the waiting mark on a tag being added or removed and block a second press", () => {
    const tags = read("components/tags/TagParts.tsx");
    expect(tags).toContain("{busy ? <WaitMark size={12} /> : <Icon name=\"close\" size={12} />}");
    expect(tags).toContain("aria-busy={busy === t.id || undefined}");
    expect(tags).toContain('aria-busy={busy === "new" || undefined}');
    expect(tags).toContain("busy={removing === t.id}");
  });
});

describe("cursors in photos, albums, tags and Clean up", () => {
  it("leave the pointer and the disabled cursor to the shared rule", () => {
    const stray = AREA.flatMap((file) =>
      read(file)
        .split("\n")
        .filter((l) => /\bcursor-pointer\b|\bdisabled:cursor-/.test(l))
        .map((l) => `${file}: ${l.trim().slice(0, 120)}`),
    );
    expect(stray).toEqual([]);
  });

  it("never put a click on something that is not a button or a link", () => {
    const stray = AREA.flatMap((file) => {
      const text = read(file);
      return [...text.matchAll(/<(div|span|li|ul|p|img|section|article|figure|tr|td)\b[^<>]*?\sonClick=/g)].map((m) => `${file}: <${m[1]} onClick>`);
    });
    expect(stray).toEqual([]);
  });

  it("keep the grabbing cursor for the whole drag while arranging an album", () => {
    const grid = read("components/albums/ArrangeGrid.tsx");
    expect(grid).toContain('document.documentElement.dataset.dragging = "move";');
    expect(grid.match(/delete document\.documentElement\.dataset\.dragging;/g)).toHaveLength(2);
    expect(grid).toContain("cursor-grab");
    expect(read(path.join("app", "globals.css"))).toMatch(/html\[data-dragging\] \* \{\s*cursor: grabbing !important;/);
  });
});
