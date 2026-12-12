import type { IconName } from "./icon-names";

export type FileKind = "folder" | "image" | "video" | "audio" | "pdf" | "doc" | "sheet" | "slides" | "code" | "markdown" | "text" | "archive" | "file";

export type BadgeKind = "folder" | "photo" | "video" | "document" | "audio" | "archive" | "other";

export const kindIcon: Record<FileKind, IconName> = {
  folder: "folder",
  image: "image",
  video: "video",
  audio: "audio",
  pdf: "pdf",
  doc: "doc",
  sheet: "sheet",
  slides: "slides",
  code: "code",
  markdown: "markdown",
  text: "doc",
  archive: "archive",
  file: "file",
};

const ext: [RegExp, FileKind][] = [
  [/\.(jpe?g|png|gif|webp|avif|heic|heif|bmp|tiff?|svg|raw|cr2|nef|dng)$/i, "image"],
  [/\.(mp4|mov|m4v|webm|mkv|avi|3gp)$/i, "video"],
  [/\.(mp3|m4a|wav|flac|aac|ogg|opus)$/i, "audio"],
  [/\.pdf$/i, "pdf"],
  [/\.(docx?|odt|rtf|pages)$/i, "doc"],
  [/\.(xlsx?|ods|csv|tsv|numbers)$/i, "sheet"],
  [/\.(pptx?|odp|key)$/i, "slides"],
  [/\.(md|markdown)$/i, "markdown"],
  [/\.(txt|log)$/i, "text"],
  [/\.(js|ts|tsx|jsx|json|py|rb|go|rs|java|c|cpp|h|css|html|sh|ya?ml|toml|sql)$/i, "code"],
  [/\.(zip|tar|gz|tgz|bz2|xz|7z|rar)$/i, "archive"],
];

export function fileKind(name: string, mime?: string | null): FileKind {
  if (name.endsWith("/")) return "folder";
  if (mime) {
    if (mime.startsWith("image/")) return "image";
    if (mime.startsWith("video/")) return "video";
    if (mime.startsWith("audio/")) return "audio";
    if (mime === "application/pdf") return "pdf";
  }
  return ext.find(([re]) => re.test(name))?.[1] ?? "file";
}

const badgeOf: Record<FileKind, BadgeKind> = {
  folder: "folder",
  image: "photo",
  video: "video",
  audio: "audio",
  pdf: "document",
  doc: "document",
  sheet: "document",
  slides: "document",
  code: "document",
  markdown: "document",
  text: "document",
  archive: "archive",
  file: "other",
};

export const badgeKind = (kind: FileKind): BadgeKind => badgeOf[kind];

// The fill is marked important because some callers still pass a background of their own.
export const BADGE_TONE: Record<BadgeKind, string> = {
  folder: "bg-group-files-tint! text-group-files",
  photo: "bg-group-photos-tint! text-group-photos",
  video: "bg-kind-video-tint! text-kind-video",
  document: "bg-group-files-tint! text-group-files",
  audio: "bg-group-protect-tint! text-group-protect",
  archive: "bg-kind-archive-tint! text-kind-archive",
  other: "bg-kind-other-tint! text-kind-other",
};
