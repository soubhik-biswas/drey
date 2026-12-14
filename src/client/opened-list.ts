import { fileHref } from "./format";

export type ListItem = { bucketId: number; bucketName: string; key: string; thumb: boolean };
export type ListId = "photos" | "photo-search" | "search" | "place" | "memories" | "starred" | "tags";
export type OpenedList = { id: ListId; href: string; label: string; first: number; total: number | null; items: ListItem[] };
export type Place = {
  prev: ListItem | null;
  next: ListItem | null;
  position: { index: number; total: number } | null;
  strip: ListItem[];
};

const STORE = "drey:opened-list";
const REACH = 500;
const STRIP_REACH = 20;

// The address says only which list a file was opened from; the list itself stays in this tab.
export const listHref = (i: Pick<ListItem, "bucketName" | "key">, id: ListId) => `${fileHref(i.bucketName, i.key)}?from=${id}`;

const same = (i: ListItem, bucketName: string, key: string) => i.bucketName === bucketName && i.key === key;

function decoded(path: string) {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

// Keeps the stretch around the opened file, so a long timeline stays small in the tab's storage.
// A total left out means the list is all there is; null means more is still to load and the count isn't known.
export function listAround(id: ListId, back: { href: string; label: string }, all: ListItem[], openedPath: string, total?: number | null): OpenedList | null {
  const seen = new Set<string>();
  const items: ListItem[] = [];
  for (const i of all) {
    const mark = `${i.bucketName}\0${i.key}`;
    if (seen.has(mark)) continue;
    seen.add(mark);
    items.push({ bucketId: i.bucketId, bucketName: i.bucketName, key: i.key, thumb: i.thumb });
  }
  const want = decoded(openedPath);
  const at = items.findIndex((i) => decoded(fileHref(i.bucketName, i.key)) === want);
  if (at < 0) return null;
  const first = Math.max(0, at - REACH);
  return { id, href: back.href, label: back.label, first, total: total === undefined ? items.length : total, items: items.slice(first, at + REACH + 1) };
}

export function placeIn(list: OpenedList | null, bucketName: string, key: string): Place | null {
  if (!list) return null;
  const at = list.items.findIndex((i) => same(i, bucketName, key));
  if (at < 0) return null;
  return {
    prev: list.items[at - 1] ?? null,
    next: list.items[at + 1] ?? null,
    position: list.total === null ? null : { index: list.first + at + 1, total: list.total },
    strip: list.items.slice(Math.max(0, at - STRIP_REACH), at + STRIP_REACH + 1),
  };
}

// A renamed or moved file keeps its place in the list it was opened from.
export function renamedIn(list: OpenedList, bucketName: string, from: string, to: string): OpenedList {
  return { ...list, items: list.items.map((i) => (same(i, bucketName, from) ? { ...i, key: to } : i)) };
}

const IDS: readonly string[] = ["photos", "photo-search", "search", "place", "memories", "starred", "tags"] satisfies ListId[];

export const isListId = (v: unknown): v is ListId => typeof v === "string" && IDS.includes(v);

const isItem = (v: unknown): v is ListItem => {
  const i = v as ListItem;
  return !!i && typeof i.bucketId === "number" && typeof i.bucketName === "string" && typeof i.key === "string" && typeof i.thumb === "boolean";
};

export function parseList(raw: string | null, id: ListId): OpenedList | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as OpenedList;
    const sound =
      v.id === id &&
      typeof v.href === "string" &&
      v.href.startsWith("/") &&
      !v.href.startsWith("//") &&
      typeof v.label === "string" &&
      Number.isInteger(v.first) &&
      (v.total === null || Number.isInteger(v.total)) &&
      Array.isArray(v.items) &&
      v.items.every(isItem);
    return sound ? v : null;
  } catch {
    return null;
  }
}

export function saveList(list: OpenedList) {
  try {
    window.sessionStorage.setItem(STORE, JSON.stringify(list));
  } catch {
    // A full or blocked store only means the viewer walks the folder instead.
  }
}

export function readList(id: ListId): OpenedList | null {
  try {
    return parseList(window.sessionStorage.getItem(STORE), id);
  } catch {
    return null;
  }
}

const plainClick = (e: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }) =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

// Goes on the element that wraps a list's links: opening a file from it notes the list the viewer should walk.
export function rememberOpened(id: ListId, label: string, items: () => ListItem[], total?: () => number | null | undefined) {
  return (e: React.MouseEvent) => {
    const a = (e.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || !plainClick(e) || a.origin !== window.location.origin || !a.pathname.startsWith("/v/")) return;
    const list = listAround(id, { href: window.location.pathname + window.location.search + window.location.hash, label }, items(), a.pathname, total?.());
    if (list) saveList(list);
  };
}
