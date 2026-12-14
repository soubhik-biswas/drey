import type { Principal } from "./access";
import { nameOf, parentOf } from "./paths";

export const SHARED_ROOT = "Shared files";

// Someone who opens a public link is never told what the storage is called.
export function shownStorageName(p: Principal, name: string): string {
  if (p.type !== "link") return name;
  return p.share.target_type === "folder" ? nameOf(p.share.target) : SHARED_ROOT;
}

// Their trail starts at what was shared, with nothing above it.
export function shownCrumbs<T extends { prefix: string }>(p: Principal, crumbs: T[]): T[] {
  if (p.type !== "link") return crumbs;
  return crumbs.filter((c) => c.prefix.length >= p.share.target.length);
}

// How much of a path's start sits above what was shared, so a page can leave it out.
export function hiddenLength(p: Principal): number {
  return p.type === "link" ? parentOf(p.share.target).length : 0;
}
