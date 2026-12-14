import { KEYS, keyCap } from "@/client/shortcuts";
import type { IconName } from "@/components/ui/icon-names";
import type { MenuAction, MenuEntry } from "@/components/ui/Menu";

export type Surface = "library" | "viewer";

export type FileAction =
  | "open"
  | "details"
  | "history"
  | "star"
  | "tags"
  | "album"
  | "share"
  | "download"
  | "copyPath"
  | "edit"
  | "move"
  | "copy"
  | "rename"
  | "look"
  | "store"
  | "askStore"
  | "askBack"
  | "rule"
  | "bringBack"
  | "lock"
  | "delete";

export type MenuItem = {
  folder: boolean;
  starred: boolean;
  locked: boolean;
  archived: boolean;
  comingBack: boolean;
  media: boolean;
  picture: boolean;
  asked: boolean;
};

// "member" is someone signed in to Drey, as opposed to a visitor on a public link. "keeping" is off where the storage has no
// Archive, Deep freeze or locks, as on Cloudflare R2.
export type MenuCan = { star: boolean; modify: boolean; upload: boolean; share: boolean; download: boolean; owner: boolean; member: boolean; keeping: boolean };

export type MenuWiring = { run: (action: FileAction) => unknown; href?: Partial<Record<FileAction, string>>; busy?: boolean };

// Sent to the server with nothing else on screen to show for it, so the menu item itself says it is working.
export const WAITS: readonly FileAction[] = ["askBack"];

// The viewer has buttons for these beside its menu, and puts an archived file's request on the page itself.
export const NOT_IN_VIEWER: readonly FileAction[] = ["open", "details", "star", "share", "download", "askStore", "askBack"];

export const STORAGE_GROUP = "Storage and protection";

// From an album or a memory, where the picture is already on screen, this goes to the file itself.
export const OPEN_FILE = "Open file";

const GROUPS: FileAction[][] = [
  ["open", "details", "history"],
  ["star", "tags", "album", "share", "download", "copyPath"],
  ["edit", "move", "copy", "rename", "look"],
  ["store", "askStore", "askBack", "rule", "bringBack", "lock"],
  ["delete"],
];

const KEEPING = GROUPS[3];

const ICON: Record<FileAction, IconName> = {
  open: "eye",
  details: "info",
  history: "versions",
  star: "star",
  tags: "tag",
  album: "album",
  share: "share",
  download: "download",
  copyPath: "copy",
  edit: "crop",
  move: "move",
  copy: "copy",
  rename: "rename",
  look: "palette",
  store: "archive",
  askStore: "archive",
  askBack: "hand",
  rule: "clock",
  bringBack: "restore",
  lock: "locked",
  delete: "trash",
};

export function actionName(action: FileAction, item: MenuItem): string {
  switch (action) {
    case "open":
      return "Open";
    case "details":
      return "Details";
    case "history":
      return "History";
    case "star":
      return item.starred ? "Unstar" : "Star";
    case "tags":
      return "Tags";
    case "album":
      return "Add to album";
    case "share":
      return "Share";
    case "download":
      return "Download";
    case "copyPath":
      return "Copy path";
    case "edit":
      return "Edit picture";
    case "move":
      return "Move";
    case "copy":
      return "Copy";
    case "rename":
      return "Rename";
    case "look":
      return "Colour and emoji";
    case "store":
      return item.archived && !item.folder ? "Change where it’s kept" : "Store for less";
    case "askStore":
      return item.asked ? "Waiting for the owner" : "Ask to store for less";
    case "askBack":
      return "Ask the owner to bring it back";
    case "rule":
      return "Set a rule for this folder";
    case "bringBack":
      return item.folder ? "Bring back the whole folder" : "Bring back";
    case "lock":
      return item.folder ? "Lock the whole folder" : item.locked ? "Lock for longer" : "Lock until a date";
    case "delete":
      return "Delete";
  }
}

export function allowed(action: FileAction, item: MenuItem, can: MenuCan): boolean {
  const change = can.modify && !item.locked;
  if (KEEPING.includes(action) && !can.keeping) return false;
  switch (action) {
    case "open":
    case "details":
      return true;
    case "history":
      return can.owner && !item.folder;
    case "star":
      return can.star;
    case "tags":
      return can.modify && !item.folder;
    case "album":
      return can.member && item.media && !item.folder;
    case "share":
      return can.share;
    case "download":
      return can.download;
    case "copyPath":
      return can.member;
    case "edit":
      return change && item.picture && !item.folder;
    case "move":
    case "rename":
    case "delete":
      return change;
    case "copy":
      return can.upload || change;
    case "look":
      return change && item.folder;
    case "store":
      return can.owner && change;
    case "askStore":
      return !can.owner && can.member && change && (item.folder || !item.archived);
    case "askBack":
      return !can.owner && can.member && !item.folder && item.archived && !item.comingBack;
    case "rule":
      return can.owner && item.folder;
    case "bringBack":
      return can.owner && item.archived && !item.comingBack;
    case "lock":
      return can.owner;
  }
}

// A key is shown only where pressing it does the same thing as choosing the item.
function shortcutFor(action: FileAction, surface: Surface): string | undefined {
  if (surface !== "library") return undefined;
  if (action === "star") return keyCap(KEYS.star, false);
  if (action === "rename") return keyCap(KEYS.rename, false);
  return undefined;
}

export function offered(item: MenuItem, can: MenuCan, surface: Surface): FileAction[] {
  return GROUPS.flat().filter((a) => allowed(a, item, can) && !(surface === "viewer" && NOT_IN_VIEWER.includes(a)));
}

// The one menu for a file or folder, wherever it is shown.
export function fileMenu(item: MenuItem, can: MenuCan, surface: Surface, wiring: MenuWiring): MenuEntry[] {
  const on = new Set(offered(item, can, surface));
  const entry = (action: FileAction): MenuAction => {
    const href = wiring.href?.[action];
    return {
      label: actionName(action, item),
      icon: action === "open" && item.folder ? "folder-open" : ICON[action],
      shortcut: shortcutFor(action, surface),
      danger: action === "delete" || undefined,
      disabled: (action === "download" && wiring.busy) || undefined,
      ...(href ? { href } : { onSelect: () => wiring.run(action), waits: WAITS.includes(action) || undefined }),
    };
  };
  const out: MenuEntry[] = [];
  for (const group of GROUPS) {
    const items = group.filter((a) => on.has(a)).map(entry);
    if (!items.length) continue;
    if (out.length) out.push("separator");
    if (group === KEEPING && items.length > 1) out.push({ submenu: STORAGE_GROUP, icon: "shield-check", items });
    else out.push(...items);
  }
  return out;
}

// A link from the Library's menu can ask the viewer to open at the file's history or in the picture editor.
export function startFrom(hash: string, can: { history: boolean; edit: boolean }): "history" | "edit" | null {
  if (hash === "#history") return can.history ? "history" : null;
  if (hash === "#edit") return can.edit ? "edit" : null;
  return null;
}

export function folderPath(typed: string): string {
  const path = typed.trim().replace(/^\/+/, "");
  return path && !path.endsWith("/") ? `${path}/` : path;
}
