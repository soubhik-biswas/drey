import { fileKind } from "@/components/ui/file-kind";
import { isSheet } from "./sheet";

export type OpeningShape = "picture" | "video" | "audio" | "page" | "table" | "text" | "file";

// The name is all there is to go on until the file's details arrive.
export function openingShape(name: string): OpeningShape {
  if (isSheet(name)) return "table";
  const kind = fileKind(name);
  if (kind === "image") return "picture";
  if (kind === "video" || kind === "audio") return kind;
  if (kind === "pdf") return "page";
  if (kind === "text" || kind === "markdown" || kind === "code") return "text";
  return "file";
}

// Only a picture or a video has a small copy worth showing while the full one opens.
export const hasSmallCopy = (shape: OpeningShape) => shape === "picture" || shape === "video";

export const folderOfViewer = (pathname: string) => (pathname.startsWith("/v/") ? pathname.replace(/^\/v\//, "/b/").replace(/\/[^/]*$/, "") : "/");

export function nameInPath(pathname: string) {
  const last = pathname.replace(/\/+$/, "").split("/").pop() ?? "";
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

// The same name a tile gives its picture, read back from the viewer's address.
export function flightOfViewer(pathname: string) {
  if (!pathname.startsWith("/v/")) return undefined;
  const id = pathname.slice(3).replace(/\/+$/, "");
  try {
    return id.split("/").map(decodeURIComponent).join("/");
  } catch {
    return undefined;
  }
}

export const VIEWER_PAGE = "fixed inset-0 z-(--layer-viewer) flex flex-col bg-paper pt-safe px-safe";
