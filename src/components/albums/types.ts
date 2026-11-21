import { formatDay } from "@/client/format";

export type AlbumItem = {
  id: number;
  bucketId: number;
  bucketName: string;
  key: string;
  name: string;
  kind: "image" | "video";
  at: number;
  thumb: boolean;
  archived: boolean;
  size: number;
  addedAt: number;
  addedBy: string | null;
};

export type AlbumSummary = {
  id: number;
  name: string;
  count: number;
  photos: number;
  videos: number;
  cover: AlbumItem | null;
  previews: AlbumItem[];
  from: number | null;
  to: number | null;
  createdAt: number;
  updatedAt: number;
  sharedLinks: number;
  contains?: boolean;
};

export type AlbumLink = {
  id: number;
  url: string;
  state: "active" | "paused" | "ended" | "stopped";
  endsAt: number;
  hasPassword: boolean;
  allowDownload: boolean;
  paused: boolean;
  opens: number;
  lastUsedAt: number | null;
  createdAt: number;
};

export type AlbumDetail = { album: AlbumSummary; items: AlbumItem[]; links: AlbumLink[]; canShare: boolean };

export type ViewerItem = { id: number; name: string; kind: "image" | "video"; at: number; thumb: boolean; archived: boolean; size: number };

const plural = (n: number, one: string, many = one + "s") => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

export function countLabel(a: { photos: number; videos: number }): string {
  if (!a.photos && !a.videos) return "Empty";
  return [a.photos ? plural(a.photos, "photo") : null, a.videos ? plural(a.videos, "video") : null].filter(Boolean).join(" · ");
}

export function rangeLabel(from: number | null, to: number | null): string | null {
  if (from === null || to === null) return null;
  const a = formatDay(from);
  const b = formatDay(to);
  return a === b ? a : `${a} to ${b}`;
}

export const albumHref = (id: number) => `/albums/${id}`;
