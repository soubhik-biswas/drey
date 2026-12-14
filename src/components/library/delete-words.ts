import { formatBytes, plural } from "@/client/format";

export type Measured = { files: number; bytes: number };

const nameOf = (key: string) => key.replace(/\/$/, "").split("/").pop() ?? key;
const isFolder = (key: string) => key.endsWith("/");

export function deleteTitle(keys: string[]): string {
  if (keys.length === 1) return `Delete ${nameOf(keys[0])}${isFolder(keys[0]) ? " and everything inside" : ""}?`;
  return `Delete ${plural(keys.length, "item")}${keys.some(isFolder) ? " and everything inside them" : ""}?`;
}

// What goes with the selection, so a folder is never deleted without its size being said.
export function deleteSummary(keys: string[], measured: Measured | null): string | null {
  if (!measured || (keys.length === 1 && !isFolder(keys[0]))) return null;
  if (!measured.files) return keys.length === 1 ? "This folder is empty." : "These folders are empty.";
  const size = `${plural(measured.files, "file")}, ${formatBytes(measured.bytes)}`;
  if (keys.length === 1) return `This folder holds ${size}. ${measured.files === 1 ? "It goes" : "They all go"} with it.`;
  return `That’s ${size} in all.`;
}

export function deleteAftermath(keys: string[], keepsDeleted: boolean, undoLimit: number): string {
  if (!keepsDeleted) return "“Keep deleted files” is off for this storage, so this can’t be undone.";
  if (keys.length > undoLimit) return "The owner can bring them back from Recently deleted.";
  return `You can undo this straight after. Later, the owner can bring ${keys.length === 1 ? "it" : "them"} back from Recently deleted.`;
}

export function deletedNotice(files: number, recoverable: boolean): { title: string; description: string } {
  return {
    title: `Deleted ${plural(files, "file")}`,
    description: recoverable ? `You can bring ${files === 1 ? "it" : "them"} back from Recently deleted.` : "This storage doesn’t keep deleted files.",
  };
}

// A deleted folder takes everything under it, wherever else those files were listed.
export function withoutDeleted<T extends { key: string }>(list: T[], deleted: string[]): T[] {
  const files = new Set(deleted.filter((k) => !isFolder(k)));
  const folders = deleted.filter(isFolder);
  if (!files.size && !folders.length) return list;
  const next = list.filter((f) => !files.has(f.key) && !folders.some((p) => f.key.startsWith(p)));
  return next.length === list.length ? list : next;
}
