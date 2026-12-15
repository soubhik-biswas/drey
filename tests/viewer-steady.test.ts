import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { arrivalFromTile, arriveFromTile, leaveTile, peekTile } from "@/client/flight";
import { flightOfViewer } from "@/components/viewer/opening";

const SRC = path.join(__dirname, "..", "src");
const read = (file: string) => fs.readFileSync(path.join(SRC, file), "utf8");
const box = { x: 10, y: 20, w: 200, h: 150 };

describe("a picture handed from one screen to the next", () => {
  it("carries its address and whether the viewer's bar is already drawn", () => {
    leaveTile("s/a.jpg", box, 1000, "/api/v1/thumb?bucket=1&key=a.jpg");
    expect(peekTile("s/a.jpg", 1100)).toEqual({ box, src: "/api/v1/thumb?bucket=1&key=a.jpg", framed: false });
    expect(peekTile("s/a.jpg", 1100)).not.toBeNull();
    expect(arrivalFromTile("s/a.jpg", 1200)).toEqual({ box, src: "/api/v1/thumb?bucket=1&key=a.jpg", framed: false });
    expect(peekTile("s/a.jpg", 1300)).toBeNull();
    leaveTile("s/a.jpg", box, 2000, undefined, true);
    expect(arrivalFromTile("s/a.jpg", 2100)?.framed).toBe(true);
    leaveTile("s/a.jpg", box, 3000);
    expect(arriveFromTile("s/a.jpg", 3100)).toEqual(box);
  });

  it("is named the same by the tile and by the viewer's address", () => {
    expect(flightOfViewer("/v/family-drive/Photos/Goa%202026/DSC_4001.jpg")).toBe("family-drive/Photos/Goa 2026/DSC_4001.jpg");
    expect(flightOfViewer("/v/family-drive/a.jpg/")).toBe("family-drive/a.jpg");
    expect(flightOfViewer("/l/abc")).toBeUndefined();
    expect(flightOfViewer("/v/family-drive/bad%E0%A4%A.jpg")).toBeUndefined();
  });
});

describe("stepping through files in the viewer", () => {
  const viewer = read("components/Viewer.tsx");

  it("changes the address without loading a page, and never empties the viewer first", () => {
    expect(viewer).toContain('window.history.replaceState(null, "", to.href)');
    expect(viewer).not.toContain("setD(null)");
    expect(viewer).not.toMatch(/router\.replace\(step\.(prev|next)\)/);
    expect(viewer).toContain("stepInPlace(go)");
  });

  it("waits for the next file and its small picture, but not for ever", () => {
    expect(viewer).toMatch(/detailOf\(to\.bucketId, to\.fileKey, \{ fresh: to\.fresh \}\)\s*\.then\(firstLook\)/);
    expect(viewer).toContain("window.setTimeout(open, STEP_WAIT)");
    expect(viewer).toContain("if (mine !== turn.current) return;");
  });

  it("asks for the files either side ahead of time", () => {
    expect(viewer).toContain("for (const side of [sides.prev, sides.next]) if (side) warmDetail(side.bucketId, side.fileKey);");
  });

  it("does not replay the opening motion on a step", () => {
    expect(viewer).toContain("if (!first) return;");
  });

  it("keeps one viewer on a shared folder link while its files are stepped through", () => {
    expect(read(path.join("app", "l", "[token]", "LinkView.tsx"))).toContain("<Viewer bucketId={info.bucketId!} fileKey={f} links={links} />");
  });
});

describe("a picture and a video while they load", () => {
  const previews = read("components/viewer/previews.tsx");

  it("keeps the small picture under the sharp one until that has arrived", () => {
    expect(previews).toContain("{small && !sharp && (");
    expect(previews).not.toContain('ready ? "opacity-0" : "opacity-100"');
  });

  it("gives the box its shape on the first frame when the small picture was seen before", () => {
    expect(previews).toContain("const known = shapeOf(small);");
  });

  it("always keeps the line for the resized-copy note, so the picture does not move when it shows", () => {
    expect(previews).toContain("{usingPreview && <PictureNote quiet={");
    expect(read("components/viewer/OpeningViewer.tsx")).toContain("{video ? <VideoNote hidden /> : <PictureNote hidden />}");
  });

  it("shows a video's poster in a box of the video's shape before the video answers", () => {
    const box = read("components/viewer/VideoBox.tsx");
    expect(previews).toContain("<VideoBox");
    expect(box).toContain("poster={poster}");
    expect(box).toContain("[container-type:size]");
    expect(box).toContain("width: `min(100cqw, calc(100cqh * ${shape.w / shape.h}))`");
  });
});
