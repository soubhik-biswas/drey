import { formatDay, plural } from "@/client/format";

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
  contributorId: number | null;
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
  sharedPeople?: number;
  hidden?: boolean;
  sharedBy?: string | null;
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
  allowAdd: boolean;
  opens: number;
  lastUsedAt: number | null;
  createdAt: number;
};

export type Contributor = { id: number; name: string; via: "link" | "person"; count: number; lastAddedAt: number | null; stopped: boolean };

export type LatestAdd = { id: number; contributorId: number; name: string; count: number; note: string | null; at: number };

export type AlbumPerson = { id: number; name: string | null; email: string | null; pending: boolean; canAdd: boolean; addedAt: number };

export type Adding = { open: boolean; live?: boolean; off: boolean; folder: { bucketId: number; bucketName: string; prefix: string } | null; linkUntil: number | null; people: number };

export type AlbumDetail = {
  album: AlbumSummary;
  items: AlbumItem[];
  links: AlbumLink[];
  canShare: boolean;
  role: "owner" | "member";
  canAdd: boolean;
  sharedBy?: string | null;
  adding: Adding;
  contributors: Contributor[];
  latest: LatestAdd[];
  people: AlbumPerson[];
};

export type ViewerItem = { id: number; name: string; kind: "image" | "video"; at: number; thumb: boolean; archived: boolean; size: number; addedBy?: string | null; contributorId?: number | null };

export function countLabel(a: { photos: number; videos: number }): string {
  if (!a.photos && !a.videos) return "Empty";
  return [a.photos ? plural(a.photos, "photo") : null, a.videos ? plural(a.videos, "video") : null].filter(Boolean).join(" · ");
}

// What happens to an album's files when the album goes: one file "stays in its folder", several "stay in their folders".
export function staysSentence(a: { photos: number; videos: number }): string {
  const n = a.photos + a.videos;
  if (!n) return "";
  if (n === 1) return `The ${a.photos ? "photo" : "video"} stays in its folder.`;
  const what = [a.photos ? plural(a.photos, "photo") : null, a.videos ? plural(a.videos, "video") : null].filter(Boolean).join(" and ");
  return `The ${what} stay in their folders.`;
}

export const albumNameProblem = (name: string) => (name.trim() ? null : "Give the album a name.");

export function rangeLabel(from: number | null, to: number | null): string | null {
  if (from === null || to === null) return null;
  const a = formatDay(from);
  const b = formatDay(to);
  return a === b ? a : `${a} to ${b}`;
}

export const albumHref = (id: number) => `/albums/${id}`;
