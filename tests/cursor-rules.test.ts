import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.join(__dirname, "..", "src");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

function walk(dir: string): string[] {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const at = path.join(dir, e.name);
    if (e.isDirectory()) return walk(at);
    return /\.(tsx?|css)$/.test(e.name) ? [at] : [];
  });
}

const css = read("app/globals.css");

function rule(value: string) {
  const end = css.indexOf(`{\n    cursor: ${value};`);
  expect(end, value).toBeGreaterThan(0);
  const start = Math.max(css.lastIndexOf("}\n", end), css.lastIndexOf("{\n", end - 1)) + 2;
  return css.slice(start, end).replace(/\s+/g, " ");
}

const stray = (pattern: RegExp) =>
  walk("").flatMap((file) =>
    read(file)
      .split("\n")
      .filter((l) => pattern.test(l))
      .map((l) => `${file}: ${l.trim().slice(0, 120)}`),
  );

describe("the mouse cursor", () => {
  it("is a pointer on everything that can be pressed", () => {
    const pointer = rule("pointer");
    for (const s of [
      "button",
      '[role="button"]',
      '[role="link"]',
      '[role="menuitem"]',
      '[role="menuitemradio"]',
      '[role="menuitemcheckbox"]',
      '[role="option"]',
      '[role="tab"]',
      '[role="switch"]',
      '[role="checkbox"]',
      '[role="radio"]',
      '[role="slider"]',
      'input[type="checkbox"]',
      'input[type="radio"]',
      'input[type="range"]',
      'input[type="file"]',
      "summary",
      "select",
      "label[data-toggle]",
      "[data-clickable]",
    ])
      expect(pointer, s).toContain(s);
    expect(pointer).toContain('label:has(input[type="checkbox"], input[type="radio"], input[type="file"], [role="checkbox"], [role="switch"], [role="radio"])');
  });

  it("stays an arrow on the label of a text box, which only moves the caret", () => {
    const pointer = rule("pointer");
    expect(pointer).not.toMatch(/label\[for\]/);
    expect(pointer).not.toMatch(/label:has\(input[,)]/);
  });

  it("is an arrow on anything switched off, and never the no-entry sign", () => {
    const off = rule("default");
    for (const s of [":disabled", '[aria-disabled="true"]', "[data-disabled]", "label:has(:disabled, [data-disabled])"]) expect(off, s).toContain(s);
    expect(stray(/not-allowed/)).toEqual([]);
  });

  it("shows work in progress on a control that is waiting, after the rule that switches it off", () => {
    const busy = rule("progress");
    expect(busy).toContain('[aria-busy="true"]:where(');
    for (const s of ["button", "a", "select", '[role="button"]', '[role="switch"]', '[role="checkbox"]', '[role="menuitem"]', '[role="tab"]']) expect(busy, s).toContain(s);
    expect(busy).toContain('label:has([aria-busy="true"])');
    expect(busy).toContain("label[data-busy]");
    expect(css.indexOf("cursor: progress;")).toBeGreaterThan(css.indexOf("cursor: default;"));
    const dim = css.slice(css.indexOf("@utility busy-dim {"), css.indexOf("@utility preview-wait"));
    expect(dim).toContain("cursor: progress;");
  });

  it("is a closed hand everywhere while something is dragged", () => {
    expect(css).toMatch(/html\[data-dragging\],\s+html\[data-dragging\] \* \{\s+cursor: grabbing !important;/);
  });

  it("shows work in progress on a file or folder that is being moved, over everything inside it", () => {
    const busy = rule("progress");
    expect(busy).toContain('[data-key][aria-busy="true"]');
    expect(busy).toContain('[data-key][aria-busy="true"] *');
    expect(read("components/Browser.tsx")).toContain('el.setAttribute("aria-busy", "true")');
  });

  it("says so while what is carried is over a place that will not take it", () => {
    expect(css).toMatch(/html\[data-dragging="blocked"\],\s+html\[data-dragging="blocked"\] \* \{\s+cursor: no-drop !important;/);
    expect(css.indexOf("cursor: no-drop !important;")).toBeGreaterThan(css.indexOf("cursor: grabbing !important;"));
    expect(read("components/library/useHandling.ts")).toContain("document.documentElement.dataset.dragging = state;");
  });

  it("comes from the shared rule alone, so no class repeats or overrules it", () => {
    expect(stray(/cursor-pointer|disabled:cursor-default/)).toEqual([]);
    const sheets = ["styles/organise.css", "styles/welcome.css"].flatMap((file) =>
      read(file)
        .split("\n")
        .filter((l) => /cursor: (pointer|default)/.test(l))
        .map((l) => `${file}: ${l.trim()}`),
    );
    expect(sheets).toEqual([]);
  });
});

describe("controls that are waiting", () => {
  const kit = (file: string) => read(path.join("components", "ui", file));

  it("say so on buttons and icon buttons, links included, and swallow a second press", () => {
    for (const file of ["Button.tsx", "IconButton.tsx"]) {
      const src = kit(file);
      expect(src.match(/aria-busy=\{loading \|\| undefined\}/g), file).toHaveLength(1);
      expect(src, file).toContain('"aria-busy": loading || undefined');
      expect(src, file).toContain("onClick: loading ? (e: React.MouseEvent<HTMLAnchorElement>) => e.preventDefault() : onClick");
      expect(src, file).toContain("disabled={disabled && !loading}");
    }
  });

  it("let a switch or a tick box save without greying out or taking a second flip", () => {
    for (const file of ["Switch.tsx", "Checkbox.tsx"]) {
      const src = kit(file);
      expect(src, file).toContain("readOnly={busy}");
      expect(src, file).toContain("aria-busy={busy || undefined}");
    }
    expect(kit("Switch.tsx")).toMatch(/<label htmlFor=\{switchId\} data-toggle="" data-disabled=\{props.disabled \? "" : undefined\} data-busy=\{busy \? "" : undefined\}/);
  });

  it("mark a table row as pressable only when the whole row acts", () => {
    expect(kit("Table.tsx")).toContain('data-clickable={interactive && props.onClick && !disabled ? "" : undefined}');
  });

  it("put the caret in a text box from anywhere on its frame", () => {
    const src = kit("Field.tsx");
    expect(src).toContain('props.disabled ? "opacity-50" : "cursor-text"');
    expect(src).toContain('e.currentTarget.querySelector("input")?.focus()');
  });
});
