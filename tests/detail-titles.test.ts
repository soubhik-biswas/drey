import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { titleWith, withSection } from "@/client/page-title";

const SRC = path.join(__dirname, "..", "src");

describe("tab titles of opened things", () => {
  it("puts the thing's own name in front of this Drey's name", () => {
    expect(titleWith("Goa 2026", "Album · Drey")).toBe("Goa 2026 · Drey");
    expect(titleWith("Goa 2026", "Album · Biswas Family")).toBe("Goa 2026 · Biswas Family");
    expect(titleWith("Kolkata", "Tags and smart folders · Drey")).toBe("Kolkata · Drey");
  });

  it("copes with odd names and odd starting titles", () => {
    expect(titleWith("  Trip ·  day   one ", "Album · Drey")).toBe("Trip · day one · Drey");
    expect(titleWith("ছবি", "Album · Drey")).toBe("ছবি · Drey");
    expect(titleWith("Goa", "Drey")).toBe("Goa · Drey");
    expect(titleWith("   ", "Album · Drey")).toBe("Album · Drey");
  });

  it("names a tag or smart folder together with the list it sits in", () => {
    expect(withSection("Wedding", "Tags")).toBe("Wedding · Tags");
    expect(titleWith(withSection("Big videos", "Smart folders")!, "Tags and smart folders · Drey")).toBe("Big videos · Smart folders · Drey");
    expect(withSection(undefined, "Tags")).toBeNull();
    expect(withSection("  ", "Tags")).toBeNull();
  });

  it("is used by every page that opens one album, place, tag or smart folder", () => {
    const views = ["components/albums/AlbumPage.tsx", "components/albums/SharedAlbumView.tsx", "app/(app)/places/[id]/page.tsx", "app/(app)/tags/page.tsx"];
    for (const view of views) expect(fs.readFileSync(path.join(SRC, view), "utf8"), view).toMatch(/usePageTitle\(/);
  });
});
