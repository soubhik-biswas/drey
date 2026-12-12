import { folderHref } from "@/client/format";
import { albumHref, countLabel } from "@/components/albums/types";
import type { HomeCover } from "./types";

export const coverHref = (c: HomeCover) => (c.kind === "album" ? albumHref(c.albumId) : folderHref(c.bucketName, c.prefix));

export const coverKind = (c: HomeCover) => (c.kind === "album" ? "Your newest album" : "Recently added");

export const coverOpen = (c: HomeCover) => (c.kind === "album" ? "Open album" : "Open folder");

// The day is added once the page knows the viewer's own time zone.
export function coverCaption(c: HomeCover, day = ""): string {
  return [coverKind(c), countLabel(c), day].filter(Boolean).join(" · ");
}

const COLUMNS = ["", "grid-cols-1", "grid-cols-2 sm:grid-cols-[2fr_1fr]", "grid-cols-2 sm:grid-cols-[2fr_1fr_1fr]", "grid-cols-2 grid-rows-2 sm:grid-cols-[2fr_1fr_1fr_1fr] sm:grid-rows-1"];

export const stripColumns = (pictures: number) => COLUMNS[Math.min(Math.max(pictures, 1), 4)];

// Three pictures cannot fill two columns evenly, so a phone shows the first two.
export const hiddenOnPhone = (pictures: number, index: number) => pictures === 3 && index === 2;
