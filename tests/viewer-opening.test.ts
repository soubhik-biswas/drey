import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OpeningViewer } from "@/components/viewer/OpeningViewer";
import { VIEWER_PAGE, folderOfViewer, hasSmallCopy, nameInPath, openingShape } from "@/components/viewer/opening";

const SRC = path.join(__dirname, "..", "src");
const read = (file: string) => fs.readFileSync(path.join(SRC, file), "utf8");
const THUMB = "/api/v1/thumb?bucket=1&key=x";
const draw = (name: string, thumb?: string) => renderToStaticMarkup(createElement(OpeningViewer, { frame: VIEWER_PAGE, name, thumb }));

describe("the shape a file opens in", () => {
  it("is worked out from the name alone", () => {
    expect(openingShape("DSC_4001.JPG")).toBe("picture");
    expect(openingShape("holi.heic")).toBe("picture");
    expect(openingShape("clip.mov")).toBe("video");
    expect(openingShape("song.mp3")).toBe("audio");
    expect(openingShape("bill.pdf")).toBe("page");
    expect(openingShape("budget.csv")).toBe("table");
    expect(openingShape("export.TSV")).toBe("table");
    expect(openingShape("Read me first.md")).toBe("text");
    expect(openingShape("notes.txt")).toBe("text");
    expect(openingShape("app.ts")).toBe("text");
    expect(openingShape("plan.xlsx")).toBe("file");
    expect(openingShape("photos.zip")).toBe("file");
    expect(openingShape("no ending")).toBe("file");
  });

  it("asks for a small copy only where one can exist", () => {
    expect((["picture", "video"] as const).every(hasSmallCopy)).toBe(true);
    expect((["audio", "page", "table", "text", "file"] as const).some(hasSmallCopy)).toBe(false);
    expect(draw("DSC_4001.jpg", THUMB)).toContain('src="/api/v1/thumb?bucket=1&amp;key=x"');
    expect(draw("clip.mp4", THUMB)).toContain("<img");
    for (const name of ["budget.csv", "notes.txt", "bill.pdf", "song.mp3", "plan.xlsx"]) expect(draw(name, THUMB), name).not.toContain("<img");
    expect(draw("DSC_4001.jpg")).not.toContain("<img");
  });

  it("says once that the file is opening and shows its name and a waiting stage", () => {
    for (const name of ["DSC_4001.jpg", "clip.mp4", "song.mp3", "bill.pdf", "budget.csv", "notes.txt", "plan.xlsx"]) {
      const html = draw(name, THUMB);
      expect(html.match(/role="status"/g), name).toHaveLength(1);
      expect(html, name).toContain(`>${name}</h1>`);
      expect(html, name).toContain("preview-wait");
    }
    expect(draw("clip.mp4")).toContain("aspect-video");
    expect(draw("DSC_4001.jpg")).toContain("aspect-[4/3]");
  });

  it("reads the name and the folder from the viewer's address", () => {
    expect(nameInPath("/v/family-drive/Photos/Goa%202026/DSC_4001.jpg")).toBe("DSC_4001.jpg");
    expect(nameInPath("/v/family-drive/Documents/100%25%20done.txt")).toBe("100% done.txt");
    expect(nameInPath("/v/family-drive/bad%E0%A4%A.txt")).toBe("bad%E0%A4%A.txt");
    expect(folderOfViewer("/v/family-drive/Photos/Goa%202026/DSC_4001.jpg")).toBe("/b/family-drive/Photos/Goa%202026");
    expect(folderOfViewer("/l/abc")).toBe("/");
  });
});

describe("the viewer while it opens", () => {
  it("uses the shaped screen in place of a pill with a turning mark", () => {
    const viewer = read("components/Viewer.tsx");
    expect(viewer).toContain("<OpeningViewer");
    expect(viewer).not.toContain("Opening the file");
    expect(viewer).not.toMatch(/\bSpinner\b/);
    expect(viewer.match(/apiUrl\("\/thumb"/g)).toHaveLength(1);
  });

  it("has a loading screen of its own on the same frame as the viewer", () => {
    const loading = read(path.join("app", "(app)", "v", "[bucket]", "[...path]", "loading.tsx"));
    expect(loading).toContain("<OpeningPage />");
    expect(loading).not.toContain("SkeletonRows");
    expect(read("components/viewer/OpeningPage.tsx")).toContain("<OpeningViewer frame={VIEWER_PAGE}");
    expect(read("components/Viewer.tsx")).toMatch(/const frame = embedded\s+\? "[^"]+"\s+: VIEWER_PAGE;/);
  });

  it("waits in the shape of a file even when the app-wide loading screen is the one that shows", () => {
    expect(read(path.join("app", "(app)", "loading.tsx"))).toContain("if (flightOfViewer(pathname)) return <OpeningPage />;");
  });
});
