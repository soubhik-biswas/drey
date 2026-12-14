export const KEYS = {
  palette: "k",
  help: "?",
  star: "s",
  selectAll: "a",
  rename: "F2",
  save: "s",
  prev: "ArrowLeft",
  next: "ArrowRight",
} as const;

export const MOD = "Mod";
export const CLICK = "click";
const ARROWS = "Arrow keys";

export type Combo = string[];
export type ShortcutCan = { change: boolean; arrange: boolean };
export type Shortcut = { does: string; keys: Combo[]; needs?: keyof ShortcutCan };
export type ShortcutGroup = { id: string; title: string; items: Shortcut[] };

const CAPS: Record<string, string> = { ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", Escape: "Esc", " ": "Space" };

export function isApple(platform: string): boolean {
  return /Mac|iPhone|iPad|iPod/.test(platform);
}

export function keyCap(key: string, apple: boolean): string {
  if (key === MOD) return apple ? "⌘" : "Ctrl";
  return CAPS[key] ?? (key.length === 1 ? key.toUpperCase() : key);
}

const SPOKEN: Record<string, string> = { ArrowLeft: "Left arrow", ArrowRight: "Right arrow", ArrowUp: "Up arrow", ArrowDown: "Down arrow", Escape: "Escape", " ": "Space", "?": "Question mark" };

export function spokenKeys(keys: Combo[], apple: boolean): string {
  const say = (key: string) => (key === MOD ? (apple ? "Command" : "Control") : (SPOKEN[key] ?? keyCap(key, apple)));
  return keys.map((combo) => combo.map(say).join(" plus ")).join(", or ");
}

const EVERYWHERE: ShortcutGroup = {
  id: "everywhere",
  title: "Everywhere",
  items: [
    { does: "Search files or go to a page", keys: [[MOD, KEYS.palette]] },
    { does: "Show or hide this list", keys: [[KEYS.help]] },
    { does: "Close a menu, a panel or this list", keys: [["Escape"]] },
  ],
};

const LIBRARY: ShortcutGroup = {
  id: "library",
  title: "Library",
  items: [
    { does: "Star or unstar the file or folder in focus", keys: [[KEYS.star]] },
    { does: "Select a run of files", keys: [["Shift", CLICK]] },
    { does: "Add or remove one without opening it", keys: [[MOD, CLICK]] },
    { does: "Select everything shown", keys: [[MOD, KEYS.selectAll]] },
    { does: "Clear the selection", keys: [["Escape"]] },
    { does: "Rename the file or folder in focus", keys: [[KEYS.rename]], needs: "change" },
  ],
};

const VIEWER: ShortcutGroup = {
  id: "viewer",
  title: "File viewer",
  items: [
    { does: "Previous file", keys: [[KEYS.prev]] },
    { does: "Next file", keys: [[KEYS.next]] },
    { does: "Star or unstar this file", keys: [[KEYS.star]] },
    { does: "Save a text file you are editing", keys: [[MOD, KEYS.save]], needs: "change" },
    { does: "Move the crop area while cropping", keys: [[ARROWS]], needs: "change" },
    { does: "Resize the crop area", keys: [["Shift", ARROWS]], needs: "change" },
  ],
};

const SLIDES: Shortcut[] = [
  { does: "Previous photo", keys: [["ArrowLeft"]] },
  { does: "Next photo", keys: [["ArrowRight"]] },
  { does: "First or last photo", keys: [["Home"], ["End"]] },
  { does: "Play or pause the slideshow", keys: [[" "], ["k"]] },
  { does: "Close the photo", keys: [["Escape"]] },
];

const ALBUM: ShortcutGroup = {
  id: "album",
  title: "Album",
  items: [
    ...SLIDES,
    { does: "Pick up or drop a photo while arranging", keys: [[" "], ["Enter"]], needs: "arrange" },
    { does: "Move the photo you picked up", keys: [[ARROWS]], needs: "arrange" },
    { does: "Put it back where it was", keys: [["Escape"]], needs: "arrange" },
  ],
};

const MEMORIES: ShortcutGroup = { id: "memories", title: "Memories", items: SLIDES };

const PHOTOS: ShortcutGroup = { id: "photos", title: "Photos", items: [{ does: "Stop selecting", keys: [["Escape"]] }] };

const STARRED: ShortcutGroup = { id: "starred", title: "Starred", items: [{ does: "Unstar the item in focus", keys: [[KEYS.star]] }] };

const PAGES: [(path: string) => boolean, ShortcutGroup][] = [
  [(p) => p === "/library" || p.startsWith("/b/"), LIBRARY],
  [(p) => p.startsWith("/v/"), VIEWER],
  [(p) => p.startsWith("/albums/"), ALBUM],
  [(p) => p === "/memories" || p.startsWith("/memories/"), MEMORIES],
  [(p) => p === "/photos" || p.startsWith("/photos/"), PHOTOS],
  [(p) => p === "/starred", STARRED],
];

const EVERYTHING: ShortcutCan = { change: true, arrange: true };

// A page says what the person may do on it. Until it has, an owner may do everything and a guest nothing extra.
export function abilities(role: "owner" | "guest", said: Partial<ShortcutCan>): ShortcutCan {
  const owner = role === "owner";
  return { change: said.change ?? owner, arrange: said.arrange ?? owner };
}

export function shortcutGroups(path: string, can: ShortcutCan = EVERYTHING): ShortcutGroup[] {
  const page = PAGES.find(([on]) => on(path))?.[1];
  if (!page) return [EVERYWHERE];
  return [{ ...page, items: page.items.filter((i) => !i.needs || can[i.needs]) }, EVERYWHERE];
}

const TYPING = "input:not([type='checkbox']):not([type='radio']), textarea, select, [contenteditable=''], [contenteditable='true']";

export function isTyping(target: unknown): boolean {
  const el = target as { closest?: (selector: string) => unknown } | null;
  return typeof el?.closest === "function" && !!el.closest(TYPING);
}

type Press = { key: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; repeat?: boolean; defaultPrevented?: boolean; target?: unknown };

export function asksForShortcuts(e: Press): boolean {
  if (e.key !== KEYS.help || e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.defaultPrevented) return false;
  return !isTyping(e.target);
}
