import type { FileKind } from "@/components/ui/file-kind";
import type { Folder, FolderColor, FolderLook } from "./types";

export type CoverKind = "emoji" | "photos" | "tint" | "kinds" | "plain";

const BADGE: Record<string, FileKind> = { image: "image", video: "video", audio: "audio", pdf: "pdf", text: "text", archive: "archive", document: "doc", other: "file" };

export const FOLDER_TINT: Record<FolderColor, string> = {
  files: "bg-group-files-tint text-group-files",
  photos: "bg-group-photos-tint text-group-photos",
  sharing: "bg-group-sharing-tint text-group-sharing",
  protect: "bg-group-protect-tint text-group-protect",
  manage: "bg-group-manage-tint text-group-manage",
};

export const badgeFor = (kind: string): FileKind => BADGE[kind] ?? "file";

// An emoji wins over photos, photos over a plain colour, and a colour over the kinds of file inside.
export function coverKind(folder: Pick<Folder, "covers" | "kinds" | "look">, shownCovers = folder.covers?.length ?? 0): CoverKind {
  if (folder.look?.emoji) return "emoji";
  if (shownCovers > 0) return "photos";
  if (folder.look?.color) return "tint";
  return folder.kinds?.length ? "kinds" : "plain";
}

// A row has no room for photos, so it shows the chosen colour, and the emoji in place of the folder glyph.
export function folderMark(look: FolderLook | undefined): { tint: string; emoji: string | null } {
  return { tint: FOLDER_TINT[look?.color ?? "files"], emoji: look?.emoji || null };
}
