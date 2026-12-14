import type { FileKind } from "@/components/ui/file-kind";
import type { Folder } from "./types";

export type CoverKind = "emoji" | "photos" | "tint" | "kinds" | "plain";

const BADGE: Record<string, FileKind> = { image: "image", video: "video", audio: "audio", pdf: "pdf", text: "text", archive: "archive", document: "doc", other: "file" };

export const badgeFor = (kind: string): FileKind => BADGE[kind] ?? "file";

// An emoji wins over photos, photos over a plain colour, and a colour over the kinds of file inside.
export function coverKind(folder: Pick<Folder, "covers" | "kinds" | "look">, shownCovers = folder.covers?.length ?? 0): CoverKind {
  if (folder.look?.emoji) return "emoji";
  if (shownCovers > 0) return "photos";
  if (folder.look?.color) return "tint";
  return folder.kinds?.length ? "kinds" : "plain";
}
