import type { FileItem, Folder, Sort } from "./types";
import { takenOf } from "./util";

export type Dir = "asc" | "desc";

export type Sorting = { sort: Sort; dir: Dir };

export const SORTS: Sort[] = ["name", "modified", "taken", "size"];

// The way round each field starts: names from A, the biggest and the newest first.
export const DEFAULT_DIR: Record<Sort, Dir> = { name: "asc", size: "desc", modified: "desc", taken: "desc" };

export const DEFAULT_SORTING: Sorting = { sort: "name", dir: "asc" };

export const SORT_LABEL: Record<Sort, string> = { name: "Name", modified: "Last change", taken: "Date taken", size: "Size" };

export const DIR_WORDS: Record<Sort, Record<Dir, string>> = {
  name: { asc: "A to Z", desc: "Z to A" },
  size: { asc: "Smallest first", desc: "Largest first" },
  modified: { asc: "Oldest first", desc: "Newest first" },
  taken: { asc: "Oldest first", desc: "Newest first" },
};

export const flip = (dir: Dir): Dir => (dir === "asc" ? "desc" : "asc");

export const withSort = (sort: Sort): Sorting => ({ sort, dir: DEFAULT_DIR[sort] });

// Pressing the field already in use turns it round; a new field starts its usual way.
export const pickSort = (now: Sorting, sort: Sort): Sorting => (now.sort === sort ? { sort, dir: flip(now.dir) } : withSort(sort));

export type Column = "name" | "size" | "date";

const DATES: Sort[] = ["taken", "modified"];

// The Date column shows when a photo was taken, so it sorts that way unless "Last change" is already chosen.
export function pickColumn(now: Sorting, column: Column): Sorting {
  if (column !== "date") return pickSort(now, column);
  return DATES.includes(now.sort) ? pickSort(now, now.sort) : withSort("taken");
}

export function ariaSort(now: Sorting, column: Column): "ascending" | "descending" | "none" {
  const on = column === "date" ? DATES.includes(now.sort) : now.sort === column;
  return on ? (now.dir === "asc" ? "ascending" : "descending") : "none";
}

const names = new Intl.Collator("en-GB", { numeric: true, sensitivity: "base" });

type Named = { key: string; name: string };

const byName = (a: Named, b: Named) => names.compare(a.name, b.name) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

// Equal values fall back to the name, and items with no value go last whichever way the list runs.
function arrange<T extends Named>(list: T[], { sort, dir }: Sorting, value: (item: T) => number | null): T[] {
  const sign = dir === "asc" ? 1 : -1;
  if (sort === "name") return [...list].sort((a, b) => sign * byName(a, b));
  return [...list].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    if (x === null || y === null) return x === y ? byName(a, b) : x === null ? 1 : -1;
    return sign * (x - y) || byName(a, b);
  });
}

type SortableFile = Pick<FileItem, "key" | "name" | "size" | "lastModified" | "takenAt" | "kind">;

export function sortFiles<T extends SortableFile>(list: T[], sorting: Sorting): T[] {
  return arrange(list, sorting, (f) => (sorting.sort === "size" ? f.size : sorting.sort === "taken" ? (takenOf(f) ?? f.lastModified) : f.lastModified));
}

type SortableFolder = Pick<Folder, "key" | "name" | "bytes" | "lastModified">;

export function sortFolders<T extends SortableFolder>(list: T[], sorting: Sorting): T[] {
  return arrange(list, sorting, (f) => (sorting.sort === "size" ? f.bytes : f.lastModified));
}

// Null when the address says nothing about order, so whatever is in use can stay.
export function readSorting(search: string): Sorting | null {
  const q = new URLSearchParams(search);
  const asked = q.get("sort");
  const way = q.get("dir");
  if (asked === null && way === null) return null;
  const sort = SORTS.find((s) => s === asked) ?? DEFAULT_SORTING.sort;
  return { sort, dir: way === "asc" || way === "desc" ? way : DEFAULT_DIR[sort] };
}

// The usual order leaves the address clean; everything else in it is kept.
export function writeSorting(search: string, { sort, dir }: Sorting): string {
  const q = new URLSearchParams(search);
  if (sort === DEFAULT_SORTING.sort) q.delete("sort");
  else q.set("sort", sort);
  if (dir === DEFAULT_DIR[sort]) q.delete("dir");
  else q.set("dir", dir);
  const out = q.toString();
  return out ? `?${out}` : "";
}
