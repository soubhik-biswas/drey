export type Box = { left: number; top: number; right: number; bottom: number };

export const boxOf = (ax: number, ay: number, bx: number, by: number): Box => ({
  left: Math.min(ax, bx),
  top: Math.min(ay, by),
  right: Math.max(ax, bx),
  bottom: Math.max(ay, by),
});

export function boxHits(box: Box, items: { key: string; box: Box }[]): string[] {
  return items.filter((i) => i.box.left <= box.right && i.box.right >= box.left && i.box.top <= box.bottom && i.box.bottom >= box.top).map((i) => i.key);
}

// The last pick only anchors a run while it is still selected.
export function rangeBetween(order: string[], from: string | null, to: string, selected?: ReadonlySet<string>): string[] {
  const b = order.indexOf(to);
  if (b < 0) return [];
  const a = from === null || (selected && !selected.has(from)) ? -1 : order.indexOf(from);
  if (a < 0) return [to];
  return order.slice(Math.min(a, b), Math.max(a, b) + 1);
}

export const draggedKeys = (key: string, selected: ReadonlySet<string>): string[] => (selected.has(key) ? [...selected] : [key]);

export function dragWords(keys: string[]): string {
  const folders = keys.filter((k) => k.endsWith("/")).length;
  const word = folders === keys.length ? "folder" : folders ? "item" : "file";
  return `${keys.length.toLocaleString("en-GB")} ${word}${keys.length === 1 ? "" : "s"}`;
}

// A drop does nothing on the folder the items are already in, on one of the dragged items, or with nothing left to move.
export function dropPlan(dragged: string[], target: string | null, from: string): { keys: string[]; dest: string } | null {
  if (target === null || target === from || dragged.includes(target)) return null;
  const keys = dragged.filter((k) => !(k.endsWith("/") && target.startsWith(k)));
  return keys.length ? { keys, dest: target } : null;
}

// Only files from the computer light the page; a dragged link or piece of text does not.
// Over a folder or a breadcrumb that will not take what is being carried, the cursor says so.
export const dragState = (over: string | null, plan: unknown): "move" | "blocked" => (over !== null && !plan ? "blocked" : "move");

export const carriesFiles = (types: ArrayLike<string> | undefined): boolean => !!types && Array.from(types).includes("Files");

export const namesBut = (items: { key: string; name: string }[], key: string): Set<string> => new Set(items.filter((i) => i.key !== key).map((i) => i.name));

export function stemEnd(name: string, folder: boolean): number {
  const dot = name.lastIndexOf(".");
  return folder || dot <= 0 ? name.length : dot;
}

export function renameProblem(next: string, taken: ReadonlySet<string> = new Set()): string | null {
  const n = next.trim();
  if (!n) return "Give it a name.";
  if (n.includes("/")) return "Names can't contain a slash.";
  if (n === "." || n === "..") return "That name isn't allowed.";
  if (new TextEncoder().encode(n).length > 255) return "That name is too long.";
  if (taken.has(n)) return `“${n}” is already here. Pick another name.`;
  return null;
}

// A window or tab that loses focus blurs the field too; a half-typed name is saved only when the person clicked elsewhere on the page.
export const blurSaves = (armed: boolean, pageFocused: boolean): boolean => armed && pageFocused;

export type GestureEnd = "drop" | "cancel" | "blur" | "lost";

// "lost" is a button that came up where the page could not see it. hold: the button is still down, so its release must not count as a click.
export function endOf(how: GestureEnd, box: boolean): { move: boolean; restore: boolean; hold: boolean } {
  if (how === "drop") return { move: !box, restore: false, hold: false };
  if (how === "lost") return { move: false, restore: false, hold: false };
  return { move: false, restore: box, hold: true };
}

// hits is null for a box that was cancelled: it gives back exactly what was selected before it began.
export function boxSelection(before: string[], adding: boolean, hits: string[] | null): string[] {
  if (hits === null) return before;
  return adding ? [...new Set([...before, ...hits])] : hits;
}
