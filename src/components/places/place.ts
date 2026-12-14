import { api } from "@/client/api";
import { formatDay, monthLabel, plural, WALL_CLOCK } from "@/client/format";

export type Place = {
  id: number;
  name: string;
  autoName: string;
  autoFrom: "town" | "folder" | "position";
  renamed: boolean;
  hidden: boolean;
  count: number;
  from: number;
  to: number;
  cover: { bucketId: number; key: string; name: string; thumb: boolean } | null;
};

export const PLACE_NAME_MAX = 80;

export const photoCount = (n: number) => plural(n, "photo");

type Named = Pick<Place, "autoName" | "autoFrom" | "renamed">;

const SOURCE = {
  town: { note: "Named after the nearest town", kind: "nearest town" },
  folder: { note: "Named after its folder", kind: "folder name" },
  position: { note: "Named from its spot on the map", kind: "map position" },
} as const;

// A place Drey names itself says where the name came from.
export function nameNote(p: Named): string | null {
  return p.renamed ? null : SOURCE[p.autoFrom].note;
}

export const autoNameKind = (p: Named) => SOURCE[p.autoFrom].kind;

export const resetLabel = (p: Named) => `Use ${autoNameKind(p)}, ${p.autoName}`;

export function monthRange(from: number, to: number) {
  const a = monthLabel(from, WALL_CLOCK);
  const b = monthLabel(to, WALL_CLOCK);
  return a === b ? a : `${a} – ${b}`;
}

export function dayRange(from: number, to: number) {
  const a = formatDay(from, WALL_CLOCK);
  const b = formatDay(to, WALL_CLOCK);
  return a === b ? a : `${a} – ${b}`;
}

export async function savePlace(id: number, change: { name?: string | null; hidden?: boolean }) {
  const r = await api<{ place: Place }>(`/places/${id}`, { method: "PATCH", body: change });
  return r.place;
}
