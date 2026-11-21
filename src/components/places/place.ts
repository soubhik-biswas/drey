import { api } from "@/client/api";
import { formatDay, monthLabel } from "@/client/format";

export type Place = {
  id: number;
  name: string;
  autoName: string;
  renamed: boolean;
  hidden: boolean;
  count: number;
  from: number;
  to: number;
  cover: { bucketId: number; key: string; name: string; thumb: boolean } | null;
};

export const PLACE_NAME_MAX = 80;

export function photoCount(n: number) {
  return `${n.toLocaleString("en-GB")} ${n === 1 ? "photo" : "photos"}`;
}

export function monthRange(from: number, to: number) {
  const a = monthLabel(from);
  const b = monthLabel(to);
  return a === b ? a : `${a} – ${b}`;
}

export function dayRange(from: number, to: number) {
  const a = formatDay(from);
  const b = formatDay(to);
  return a === b ? a : `${a} – ${b}`;
}

export async function savePlace(id: number, change: { name?: string | null; hidden?: boolean }) {
  const r = await api<{ place: Place }>(`/places/${id}`, { method: "PATCH", body: change });
  return r.place;
}
