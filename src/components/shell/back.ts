"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { navItems, otherPages, type Role } from "./nav";

export type Up = { href: string; label: string; history?: boolean };

const DETAIL_HOME: Record<string, Up> = {
  albums: { href: "/albums", label: "Albums" },
  places: { href: "/places", label: "Places" },
  vault: { href: "/vault", label: "Vault" },
  paused: { href: "/settings/protection", label: "Protection", history: true },
};
const SUB_PAGE_HOME: Record<string, Up> = {
  "/settings/storage/connect": { href: "/settings/storage", label: "Storage" },
  "/photos/search": { href: "/photos", label: "Photos", history: true },
};
// Reached from the search box, the bell or the account button, so Back returns to wherever that was.
const ASIDE_PAGES = new Set(["/search", "/notifications", "/account"]);

const trim = (path: string) => (path.length > 1 ? path.replace(/\/+$/, "") : path);

// Where Back goes from a page that isn't a main section, or null on a main section.
export function parentOf(path: string, role: Role): Up | null {
  const clean = trim(path);
  if (SUB_PAGE_HOME[clean]) return SUB_PAGE_HOME[clean];
  if (ASIDE_PAGES.has(clean)) return { href: "/home", label: "Home", history: true };
  const parts = clean.split("/").filter(Boolean);
  if (parts[0] === "b" && parts.length >= 2) {
    // A guest may not be able to open the folders above their share, so until the folder loads Back goes to their list.
    if (role !== "owner") return { href: "/shared", label: "Shared with you" };
    if (parts.length === 2) return null;
    return { href: "/" + parts.slice(0, -1).join("/"), label: segment(parts[parts.length - 2]) };
  }
  if (parts.length === 2 && DETAIL_HOME[parts[0]]) return DETAIL_HOME[parts[0]];
  return null;
}

function segment(raw: string) {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

// What the phone app bar shows before the page has published its own title.
export function titleFor(path: string, role: Role): string | null {
  const clean = trim(path);
  const parts = clean.split("/").filter(Boolean);
  if (parts[0] === "b" && parts.length >= 2) return segment(parts[parts.length - 1]);
  const page = [...navItems(role), ...otherPages(role)].find((i) => clean === i.href || clean.startsWith(i.href + "/"));
  return page?.label ?? null;
}

const decoded = (path: string) => trim(path).split("/").map(segment).join("/");

export const samePath = (a: string, b: string) => decoded(a) === decoded(b);

let current: string | null = null;
let previous: string | null = null;

export function useTrackPath() {
  const path = usePathname();
  useEffect(() => {
    if (path === current) return;
    previous = current;
    current = path;
  }, [path]);
}

// Back to the page you just came from keeps its place; otherwise it opens the page above.
export function useGoUp(up: Up | null) {
  const router = useRouter();
  return () => {
    if (!up) return;
    if (previous && (up.history || samePath(previous, up.href))) router.back();
    else router.push(up.href);
  };
}
