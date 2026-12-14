import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.join(__dirname, "..", "src");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

const tokens = read("styles/tokens.css");
const layer = (name: string) => Number(tokens.match(new RegExp(`--layer-${name}:\\s*(\\d+);`))?.[1]);
const levelOf = (file: string, marker: string) => {
  const line = read(file)
    .split("\n")
    .find((l) => l.includes(marker));
  return Number(line?.match(/\bz-(\d+)\b/)?.[1]);
};

describe("what sits on top of what", () => {
  const scrims = [
    ["components/ui/Dialog.tsx", "BaseDialog.Backdrop"],
    ["components/ui/Sheet.tsx", "bg-scrim"],
    ["components/shell/CommandPalette.tsx", "BaseDialog.Backdrop"],
  ] as const;

  it("keeps the tray under every dialog's dimmed backdrop", () => {
    expect(read("components/UploadPanel.tsx")).toContain('"fixed z-(--layer-tray) ');
    for (const [file, marker] of scrims) expect(layer("tray"), file).toBeLessThan(levelOf(file, marker));
  });

  it("keeps the tray above the full-screen viewers, which sit above the bottom bars", () => {
    expect(read("components/viewer/opening.ts")).toContain('VIEWER_PAGE = "fixed inset-0 z-(--layer-viewer) ');
    expect(read("components/Viewer.tsx")).toContain(": VIEWER_PAGE;");
    expect(read("components/albums/AlbumViewer.tsx")).toContain('"fixed inset-0 z-(--layer-viewer) ');
    expect(layer("tray")).toBeGreaterThan(layer("viewer"));
    expect(layer("viewer")).toBeGreaterThan(levelOf("components/library/SelectionBar.tsx", "fixed inset-x-3"));
    expect(layer("viewer")).toBeGreaterThan(levelOf("components/shell/PhoneBottomBar.tsx", "fixed inset-x-0 bottom-0"));
  });

  it("keeps viewers under dialogs, so a dialog opened from a viewer covers it", () => {
    for (const [file, marker] of scrims) expect(layer("viewer"), file).toBeLessThan(levelOf(file, marker));
  });
});
