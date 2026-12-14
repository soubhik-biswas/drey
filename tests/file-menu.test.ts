import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { KEYS, keyCap } from "@/client/shortcuts";
import {
  NOT_IN_VIEWER,
  OPEN_FILE,
  STORAGE_GROUP,
  actionName,
  fileMenu,
  folderPath,
  offered,
  startFrom,
  type FileAction,
  type MenuCan,
  type MenuItem,
  type Surface,
} from "@/components/library/file-menu";
import type { MenuAction, MenuEntry } from "@/components/ui/Menu";

const photo: MenuItem = { folder: false, starred: false, locked: false, archived: false, comingBack: false, media: true, picture: true, asked: false };
const folder: MenuItem = { ...photo, folder: true, media: false, picture: false };
const owner: MenuCan = { star: true, modify: true, upload: true, share: true, download: true, owner: true, member: true, keeping: true };
const editor: MenuCan = { ...owner, owner: false, share: false };
const viewer: MenuCan = { star: true, modify: false, upload: false, share: false, download: true, owner: false, member: true, keeping: true };
const visitor: MenuCan = { star: false, modify: false, upload: false, share: false, download: true, owner: false, member: false, keeping: true };

const ALL: FileAction[] = ["open", "details", "history", "star", "tags", "album", "share", "download", "copyPath", "edit", "move", "copy", "rename", "look", "store", "askStore", "askBack", "rule", "bringBack", "lock", "delete"];
const CHANGES: FileAction[] = ["tags", "edit", "move", "copy", "rename", "look", "store", "askStore", "rule", "bringBack", "lock", "delete"];

const flat = (entries: MenuEntry[]): MenuAction[] =>
  entries.flatMap((e) => (e === "separator" || "heading" in e ? [] : "submenu" in e ? flat(e.items) : [e]));
const names = (item: MenuItem, can: MenuCan, surface: Surface) => flat(fileMenu(item, can, surface, { run: () => {} })).map((e) => e.label);

describe("the menu for a file or folder", () => {
  it("offers the same things under the same names in the Library and in the viewer", () => {
    for (const item of [photo, { ...photo, archived: true }, { ...photo, locked: true }, { ...photo, starred: true, picture: false }])
      for (const can of [owner, editor, viewer, visitor]) {
        const viewerOnly = new Set(NOT_IN_VIEWER.map((a) => actionName(a, item)));
        expect(names(item, can, "library").filter((n) => !viewerOnly.has(n))).toEqual(names(item, can, "viewer"));
      }
  });

  it("leaves out of the viewer only what it shows as buttons or on the page", () => {
    expect([...NOT_IN_VIEWER].sort()).toEqual(["askBack", "askStore", "details", "download", "open", "share", "star"]);
    const inViewer = offered(photo, owner, "viewer");
    for (const action of NOT_IN_VIEWER) expect(inViewer).not.toContain(action);
    expect(offered(photo, owner, "library").filter((a) => !NOT_IN_VIEWER.includes(a))).toEqual(inViewer);
  });

  it("gives every feature one name, and no name to two features", () => {
    const states: MenuItem[] = [photo, folder, { ...photo, starred: true }, { ...photo, locked: true }, { ...photo, archived: true }, { ...photo, asked: true }, { ...folder, archived: true }];
    const owners = new Map<string, FileAction>();
    for (const action of ALL)
      for (const state of states) {
        const name = actionName(action, state);
        expect(name.length).toBeGreaterThan(0);
        expect(owners.get(name) ?? action, name).toBe(action);
        owners.set(name, action);
      }
    expect(actionName("history", photo)).toBe("History");
    expect(actionName("download", photo)).toBe("Download");
    expect(actionName("details", photo)).toBe("Details");
  });

  it("uses those names for what the items open", () => {
    const read = (path: string) => readFileSync(`${process.cwd()}/src/components/${path}`, "utf8");
    expect(read("viewer/InfoPanel.tsx")).toContain('label: "History"');
    expect(read("viewer/InfoPanel.tsx")).not.toContain('label: "Versions"');
    expect(read("Viewer.tsx")).toContain('label="Download"');
    expect(read("Viewer.tsx")).toContain('label="Details"');
    expect(read("storage/LockDialog.tsx")).toContain(actionName("lock", folder));
    expect(read("storage/LockDialog.tsx")).toContain(actionName("lock", photo));
    expect(read("storage/BringBackDialog.tsx")).toContain(`title="${actionName("bringBack", photo)}"`);
    expect(read("storage/FolderBringBackDialog.tsx")).toContain(actionName("bringBack", folder));
    expect(read("albums/AddToAlbumDialog.tsx")).toContain(`title="${actionName("album", photo)}"`);
    expect(read("library/FolderLookPanel.tsx")).toContain(actionName("look", folder));
    for (const path of ["albums/AlbumPage.tsx", "photos/MemorySlideshow.tsx"]) expect(read(path)).toContain("label: OPEN_FILE");
    expect(OPEN_FILE).toBe("Open file");
  });

  it("is written in one place: the Library and the viewer build no menu of their own for a file", () => {
    const read = (path: string) => readFileSync(`${process.cwd()}/src/components/${path}`, "utf8");
    for (const path of ["Browser.tsx", "Viewer.tsx"]) {
      expect(read(path)).toContain("fileMenu(");
      for (const label of ["Rename", "Move", "Copy path", "Add to album", "Store for less", "Lock until a date", "Delete"]) expect(read(path), `${path}: ${label}`).not.toContain(`label: "${label}"`);
    }
  });

  it("gives someone who can only look nothing that changes a file", () => {
    for (const item of [photo, folder, { ...photo, archived: true }, { ...photo, locked: true }])
      for (const surface of ["library", "viewer"] as const) {
        for (const can of [viewer, visitor]) for (const action of CHANGES) expect(offered(item, can, surface), `${surface}: ${action}`).not.toContain(action);
      }
    expect(offered(photo, viewer, "library")).toEqual(["open", "details", "star", "album", "download", "copyPath"]);
  });

  it("keeps paths, albums, history and asking the owner away from a visitor on a public link", () => {
    const got = offered({ ...photo, archived: true }, visitor, "library");
    for (const action of ["copyPath", "album", "history", "askStore", "askBack"] as const) expect(got).not.toContain(action);
    expect(offered(photo, { ...visitor, modify: true, upload: true }, "library")).not.toContain("askStore");
  });

  it("holds a locked file still, but lets its owner lock it for longer", () => {
    const got = offered({ ...photo, locked: true }, owner, "library");
    for (const action of ["edit", "move", "rename", "store", "delete"] as const) expect(got).not.toContain(action);
    expect(got).toContain("copy");
    expect(got).toContain("lock");
    expect(actionName("lock", { ...photo, locked: true })).toBe("Lock for longer");
  });

  it("lets a guest ask the owner where they cannot act themselves", () => {
    expect(offered(photo, editor, "library")).toContain("askStore");
    expect(actionName("askStore", { ...photo, asked: true })).toBe("Waiting for the owner");
    expect(offered({ ...photo, archived: true }, viewer, "library")).toContain("askBack");
    expect(offered({ ...photo, archived: true, comingBack: true }, viewer, "library")).not.toContain("askBack");
    expect(offered({ ...photo, archived: true }, owner, "library")).toContain("bringBack");
  });

  it("keeps folder-only and picture-only items to folders and pictures", () => {
    expect(offered(folder, owner, "library")).toEqual(expect.arrayContaining(["look", "rule", "lock"]));
    for (const action of ["tags", "history", "album", "edit"] as const) expect(offered(folder, owner, "library")).not.toContain(action);
    for (const action of ["look", "rule"] as const) expect(offered(photo, owner, "library")).not.toContain(action);
    expect(offered({ ...photo, picture: false }, owner, "viewer")).not.toContain("edit");
    expect(offered({ ...photo, media: false }, owner, "viewer")).not.toContain("album");
  });

  it("keeps one order and grouping: storage choices together, Delete last and marked", () => {
    const menu = fileMenu(photo, owner, "library", { run: () => {} });
    const last = menu[menu.length - 1] as MenuAction;
    expect(last.label).toBe("Delete");
    expect(last.danger).toBe(true);
    expect(menu[menu.length - 2]).toBe("separator");
    const group = menu.find((e) => e !== "separator" && "submenu" in e);
    expect(group && "submenu" in group ? [group.submenu, flat(group.items).map((e) => e.label)] : null).toEqual([STORAGE_GROUP, ["Store for less", "Lock until a date"]]);
    expect(names(photo, owner, "library")).toEqual([
      "Open",
      "Details",
      "History",
      "Star",
      "Tags",
      "Add to album",
      "Share",
      "Download",
      "Copy path",
      "Edit picture",
      "Move",
      "Copy",
      "Rename",
      "Store for less",
      "Lock until a date",
      "Delete",
    ]);
    const single = fileMenu(photo, editor, "library", { run: () => {} });
    expect(single.some((e) => e !== "separator" && "submenu" in e)).toBe(false);
    expect(flat(single).map((e) => e.label)).toContain("Ask to store for less");
    expect(menu[0]).not.toBe("separator");
    expect(menu.some((e, i) => e === "separator" && menu[i + 1] === "separator")).toBe(false);
  });

  it("shows a key only where pressing it does the same thing", () => {
    const keyed = (surface: Surface) => Object.fromEntries(flat(fileMenu(photo, owner, surface, { run: () => {} })).filter((e) => e.shortcut).map((e) => [e.label, e.shortcut]));
    expect(keyed("library")).toEqual({ Star: keyCap(KEYS.star, false), Rename: keyCap(KEYS.rename, false) });
    expect(keyed("viewer")).toEqual({});
  });

  it("runs the chosen action, or follows a link where the surface gives one", () => {
    const ran: FileAction[] = [];
    const menu = flat(fileMenu(photo, owner, "library", { run: (a) => ran.push(a), href: { open: "/v/home/a.jpg", history: "/v/home/a.jpg#history" }, busy: true }));
    const by = (label: string) => menu.find((e) => e.label === label)!;
    expect(by("Open").href).toBe("/v/home/a.jpg");
    expect(by("Open").onSelect).toBeUndefined();
    expect(by("History").href).toBe("/v/home/a.jpg#history");
    by("Rename").onSelect?.();
    by("Delete").onSelect?.();
    expect(ran).toEqual(["rename", "delete"]);
    expect(by("Download").disabled).toBe(true);
    expect(flat(fileMenu(folder, owner, "library", { run: () => {} }))[0].icon).toBe("folder-open");
  });

  it("opens the viewer at the history or the editor only for someone allowed there", () => {
    expect(startFrom("#history", { history: true, edit: false })).toBe("history");
    expect(startFrom("#history", { history: false, edit: true })).toBeNull();
    expect(startFrom("#edit", { history: true, edit: true })).toBe("edit");
    expect(startFrom("#edit", { history: true, edit: false })).toBeNull();
    expect(startFrom("", { history: true, edit: true })).toBeNull();
    expect(startFrom("#other", { history: true, edit: true })).toBeNull();
  });

  it("reads a typed folder the same way wherever it is typed", () => {
    expect(folderPath(" /Photos/2026 ")).toBe("Photos/2026/");
    expect(folderPath("Photos/")).toBe("Photos/");
    expect(folderPath("  ")).toBe("");
    expect(folderPath("ছবি")).toBe("ছবি/");
  });
});
