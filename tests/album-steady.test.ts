import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.join(__dirname, "..", "src");
const read = (file: string) => fs.readFileSync(path.join(SRC, file), "utf8");

describe("stepping through an album or a memory", () => {
  const album = read("components/albums/AlbumViewer.tsx");

  it("keeps the picture on screen until the next one can be drawn", () => {
    expect(album).toContain("void look(target, holdFor(item)).then(() => live && setShowing(item));");
    expect(album).toContain("<Shown {...props} item={waiting ? showing : item} />");
    expect(album).not.toContain("key={src}");
    expect(album).not.toMatch(/<img[^>]*animate-fade-in/);
  });

  it("plays a video in the same poster box as the file viewer", () => {
    expect(album).toContain("<VideoBox key={item.id} url={src} poster={item.thumb && thumbUrl ? thumbUrl(item) : undefined}");
    for (const file of ["components/albums/AlbumPage.tsx", "components/albums/SharedAlbumView.tsx", "components/photos/MemorySlideshow.tsx"]) expect(read(file), file).toContain("thumbUrl={");
  });
});
