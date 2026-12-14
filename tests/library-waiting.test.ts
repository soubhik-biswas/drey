import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.join(__dirname, "..", "src");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

function walk(at: string): string[] {
  if (fs.statSync(path.join(root, at)).isFile()) return [at];
  return fs.readdirSync(path.join(root, at), { withFileTypes: true }).flatMap((e) => {
    const next = path.join(at, e.name);
    if (e.isDirectory()) return walk(next);
    return e.name.endsWith(".tsx") ? [next] : [];
  });
}

const AREA = [
  "components/library",
  "components/Browser.tsx",
  "components/UploadPanel.tsx",
  "components/upload",
  "components/storage",
  "components/viewer",
  "components/BucketSetup.tsx",
  "components/vault",
  path.join("app", "(app)", "b"),
  path.join("app", "(app)", "library"),
  path.join("app", "(app)", "(owner)", "vault"),
  path.join("app", "(app)", "(owner)", "deleted"),
].flatMap(walk);

const lines = (test: (line: string) => boolean) =>
  AREA.flatMap((file) =>
    read(file)
      .split("\n")
      .filter(test)
      .map((l) => `${file}: ${l.trim()}`),
  );

describe("waiting in the Library, the viewer, storage and the vault", () => {
  it("covers the files it is meant to", () => {
    expect(AREA.length).toBeGreaterThan(50);
  });

  it("never stands in for content with the old framed rows", () => {
    expect(lines((l) => l.includes("SkeletonRows"))).toEqual([]);
  });

  it("names every placeholder whose content has a shape", () => {
    const expected: Record<string, string> = {
      "components/library/DetailsPanel.tsx": "Loading details",
      "components/library/TagSelectionDialog.tsx": "Loading tags",
      "components/library/DeleteDialog.tsx": "Counting what’s inside",
      "components/library/FolderStates.tsx": "Loading the folder",
      "components/viewer/previews.tsx": "Loading the text",
      "components/viewer/TextEditor.tsx": "Opening the text",
      "components/viewer/ImageEditor.tsx": "Loading the picture",
      "components/viewer/ZipPreview.tsx": "Reading what’s inside",
      "components/storage/AskOwner.tsx": "Checking whether you’ve asked already",
      "components/BucketSetup.tsx": "Getting ready to read your files",
    };
    for (const [file, label] of Object.entries(expected)) expect(read(file), file).toContain(`<LoadingRegion label="${label}"`);
    expect(read("components/library/ActionPanels.tsx")).toContain("<LoadingRegion label={`Loading the folders in ${node.name}`}>");
    expect(read("components/BucketSetup.tsx")).toMatch(/<ListSkeleton [^>]*label="Checking your storage"/);
  });

  it("draws the vault's waiting screens in the shape of the vault", () => {
    const vault = path.join("app", "(app)", "(owner)", "vault");
    expect(read(path.join(vault, "loading.tsx"))).toContain("<VaultListSkeleton label={null} />");
    expect(read(path.join(vault, "page.tsx"))).toContain('<VaultListSkeleton label="Loading vaults" />');
    expect(read(path.join(vault, "[id]", "loading.tsx"))).toContain("<VaultDoorSkeleton label={null} />");
    expect(read(path.join(vault, "[id]", "page.tsx"))).toMatch(/key \? <VaultOpenSkeleton label="Loading the vault" \/> : <VaultDoorSkeleton label="Loading the vault" \/>/);
    expect(read("components/vault/VaultFiles.tsx")).toContain('<VaultFilesSkeleton label="Decrypting file names" />');
  });

  it("offers a way to try again when details fail to load", () => {
    const panel = read("components/library/DetailsPanel.tsx");
    expect(panel).toMatch(/title="Couldn’t load the details"[\s\S]{0,200}Try again/);
  });

  it("shows the waiting mark on the buttons that start work", () => {
    expect(read("components/viewer/TextEditor.tsx")).toMatch(/icon="check"\s+loading=\{status === "saving"\}/);
    expect(read("components/viewer/ZipUnpack.tsx")).toMatch(/loading=\{stopping\}/);
    expect(read("components/library/FolderStates.tsx")).toMatch(/icon="refresh" loading=\{loading\} onClick=\{onRetry\}/);
    const setup = read("components/BucketSetup.tsx");
    expect(setup).toMatch(/loading=\{busy === "test"\} disabled=\{!!busy \|\| !filled\} onClick=\{test\}>\s+Test again/);
    expect(setup.match(/loading=\{busy === "checks"\}/g)?.length).toBe(3);
  });
});

describe("the mouse cursor in the Library, the viewer, storage and the vault", () => {
  it("leaves the pointer to the shared rule instead of a class on each control", () => {
    expect(lines((l) => /(?<![:\w-])cursor-pointer/.test(l))).toEqual([]);
  });

  it("only gives a slider the pointer while it can be moved", () => {
    const sliders = lines((l) => l.includes("cursor-pointer"));
    expect(sliders.length).toBe(2);
    for (const line of sliders) expect(line).toContain("accent-action enabled:cursor-pointer");
  });

  it("opens a vault file from a real button that covers its row", () => {
    const vault = read("components/vault/VaultFiles.tsx");
    const row = vault.slice(vault.indexOf("{files.map((f) => ("), vault.indexOf("<Fab "));
    expect(row).not.toMatch(/<TableRow[^>]*onClick/);
    expect(row).not.toContain("tabIndex");
    expect(row).toMatch(/<button\s+type="button"\s+aria-label=\{`Open \$\{f\.name\}`\}/);
    expect(row).toContain("before:absolute before:inset-0");
  });

  it("shows a closed hand while a zoomed picture is being dragged", () => {
    expect(read("components/viewer/previews.tsx")).toContain('"cursor-grab active:cursor-grabbing" : "cursor-zoom-in"');
  });
});
