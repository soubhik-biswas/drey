import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { iconButtonClass, type IconButtonVariant } from "@/components/ui/IconButton";

const root = path.join(__dirname, "..", "src");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

function walk(dir: string): string[] {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const at = path.join(dir, e.name);
    if (e.isDirectory()) return walk(at);
    return e.name.endsWith(".tsx") ? [at] : [];
  });
}

const lines = (file: string, has: string) => read(file).split("\n").filter((l) => l.includes(has));

describe("small buttons on a touch screen", () => {
  it("gives every icon button the larger touch target, small or regular, in every style", () => {
    const variants: IconButtonVariant[] = ["ghost", "outline", "primary", "danger", "glass"];
    for (const variant of variants)
      for (const dense of [true, false]) expect(iconButtonClass({ variant, dense }).split(" "), `${variant} ${dense ? "small" : "regular"}`).toContain("hit-area");
    expect(read("components/ui/Checkbox.tsx")).toMatch(/"hit-area /);
  });

  it("grows that target to 44 px on touch and on narrow screens, on all four sides", () => {
    const css = read("app/globals.css");
    const rule = css.slice(css.indexOf("@utility hit-area {"), css.indexOf("@utility paper-dots"));
    expect(rule).toMatch(/@media \(pointer: coarse\), \(max-width: 767px\)/);
    for (const side of ["top", "bottom", "left", "right"]) expect(rule, side).toContain(`${side}: min(0px, calc((100% - 44px) / 2));`);
  });

  it("draws every More button with the shared button, never a hand-made one", () => {
    const stray = walk("").flatMap((file) =>
      read(file)
        .split("\n")
        .filter((l) => l.includes('icon="more"') && !/<(IconButton|Button)\b/.test(l))
        .map((l) => `${file}: ${l.trim()}`),
    );
    expect(stray).toEqual([]);
  });

  it("keeps the More button on a tile clear of anything that would clip its touch target", () => {
    for (const file of ["components/library/GridView.tsx", "components/starred/StarredItems.tsx"]) {
      const holders = lines(file, "items-end justify-end");
      expect(holders.length, file).toBeGreaterThan(0);
      for (const l of [...holders, ...lines(file, 'className="group relative min-w-0')]) expect(l, file).not.toContain("overflow-hidden");
    }
    // An album photo clips at its own edge, so its corner button sits a full 6 px inside.
    const album = lines("components/albums/MediaTile.tsx", "{corner && !selecting");
    expect(album).toHaveLength(1);
    expect(album[0]).toContain("absolute top-1.5 right-1.5");
    const card = lines("components/albums/AlbumsList.tsx", "absolute top-2 right-2");
    expect(card).toHaveLength(1);
  });

  it("gives a More button that sits on a picture the dark glass, never a white box", () => {
    const onPicture = [...lines("components/albums/AlbumPage.tsx", "corner={owner"), ...lines("components/albums/AlbumsList.tsx", "label={`Options for ${album.name}`}")];
    expect(onPicture).toHaveLength(2);
    for (const l of onPicture) expect(l).toContain('variant="glass"');
  });
});

describe("buttons that delete", () => {
  it("never wear the main action's colour", () => {
    const bins = walk("").flatMap((file) => lines(file, 'icon="trash"').filter((l) => /<Button\b/.test(l)).map((l) => `${file}: ${l.trim()}`));
    expect(bins.length).toBeGreaterThan(5);
    expect(bins.filter((l) => l.includes('variant="primary"'))).toEqual([]);
    const cleanUp = lines("app/(app)/(owner)/cleanup/page.tsx", 'icon="trash" onClick={() => setConfirm(true)}');
    expect(cleanUp).toHaveLength(1);
    expect(cleanUp[0]).toContain('variant="danger"');
  });
});
