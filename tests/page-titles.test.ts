import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { lastSegment } from "@/lib/route-params";

const APP = path.join(__dirname, "..", "src", "app");

function pages(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return pages(full);
    return e.name === "page.tsx" ? [full] : [];
  });
}

const named = (file: string) => fs.existsSync(file) && /export (const metadata|async function generateMetadata)/.test(fs.readFileSync(file, "utf8"));

describe("tab titles", () => {
  it("gives every page its own title, so no tab is just the name of the app", () => {
    const redirectsOnly = [path.join(APP, "page.tsx")];
    const unnamed = pages(APP)
      .filter((p) => !redirectsOnly.includes(p))
      .filter((p) => !named(p) && !named(path.join(path.dirname(p), "layout.tsx")))
      .map((p) => path.relative(APP, p));
    expect(unnamed).toEqual([]);
  });

  it("keeps the name of the app on pages that sit under a titled section", () => {
    const layouts = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) return layouts(full);
        return e.name === "layout.tsx" ? [full] : [];
      });
    const plain = layouts(APP)
      .filter((l) => /export const metadata/.test(fs.readFileSync(l, "utf8")))
      .filter((l) => pages(path.dirname(l)).some((p) => path.dirname(p) !== path.dirname(l)))
      .map((l) => path.relative(APP, l));
    expect(plain).toEqual([]);
  });

  it("names a folder or file tab after the last part of its path", () => {
    expect(lastSegment(["Trips", "Goa%202024"], "family-drive")).toBe("Goa 2024");
    expect(lastSegment(["Trips", "Goa 2024", "IMG_0042.jpg"], "family-drive")).toBe("IMG_0042.jpg");
    expect(lastSegment(undefined, "family-drive")).toBe("family-drive");
    expect(lastSegment([], "family-drive")).toBe("family-drive");
    expect(lastSegment(["%E0%A6%9B%E0%A6%AC%E0%A6%BF"], "family-drive")).toBe("ছবি");
  });
});
