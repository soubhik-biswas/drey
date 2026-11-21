import type { IconName } from "@/components/ui";
import { api } from "@/client/api";

export type Role = "owner" | "guest";
export type Me = { name: string; role: Role; email: string };
export type StorageItem = { id: number; name: string; reachable: boolean; bytes: number };

export type NavSearch = { get(name: string): string | null } | null;

export type NavItem = {
  href: string;
  label: string;
  short: string;
  icon: IconName;
  group: "main" | "owner";
  match?: (path: string, search?: NavSearch) => boolean;
};

const onRequestsTab = (path: string, search?: NavSearch) => path === "/shares" && search?.get("tab") === "requests";

const under = (href: string) => (path: string) => path === href || path.startsWith(href + "/");

export function navItems(role: Role): NavItem[] {
  const owner = role === "owner";
  const items: (NavItem | false)[] = [
    { href: "/home", label: "Home", short: "Home", icon: "home", group: "main" },
    owner
      ? { href: "/library", label: "Library", short: "Library", icon: "files", group: "main", match: (p) => p === "/library" || p.startsWith("/b/") }
      : { href: "/shared", label: "Shared with you", short: "Shared", icon: "shared", group: "main" },
    { href: "/photos", label: "Photos", short: "Photos", icon: "photos", group: "main", match: (p) => p === "/photos" || (p.startsWith("/photos/") && !p.startsWith("/photos/search")) },
    { href: "/memories", label: "Memories", short: "Memories", icon: "sparkle", group: "main" },
    { href: "/places", label: "Places", short: "Places", icon: "pin-map", group: "main" },
    { href: "/starred", label: "Starred", short: "Starred", icon: "star", group: "main" },
    { href: "/albums", label: "Albums", short: "Albums", icon: "album", group: "main" },
    owner && { href: "/shares", label: "Sharing", short: "Sharing", icon: "share", group: "main", match: (p, q) => under("/shares")(p) && !onRequestsTab(p, q) },
    owner && { href: "/shares?tab=requests", label: "File requests", short: "Requests", icon: "inbox-in", group: "main", match: onRequestsTab },
    { href: "/search", label: "Search", short: "Search", icon: "search", group: "main" },
    { href: "/tags", label: "Tags and smart folders", short: "Tags", icon: "tag", group: "main" },
    owner && { href: "/deleted", label: "Recently deleted", short: "Deleted", icon: "trash", group: "main" },
    owner && { href: "/vault", label: "Vault", short: "Vault", icon: "vault", group: "main" },
    { href: "/backup", label: "Phone backup", short: "Backup", icon: "backup", group: "main" },
    { href: "/notifications", label: "Notifications", short: "Alerts", icon: "bell", group: "main" },
    owner && { href: "/cleanup", label: "Clean up", short: "Clean up", icon: "broom", group: "owner" },
    owner && { href: "/people", label: "People", short: "People", icon: "group", group: "owner" },
    owner && { href: "/access", label: "Access review", short: "Access", icon: "shield-check", group: "owner" },
    owner && { href: "/activity", label: "Activity", short: "Activity", icon: "activity", group: "owner" },
    owner && { href: "/cost", label: "Cost", short: "Cost", icon: "coin", group: "owner" },
    owner && { href: "/moves", label: "Pending moves", short: "Moves", icon: "hourglass", group: "owner" },
    owner && {
      href: "/settings",
      label: "Settings",
      short: "Settings",
      icon: "settings",
      group: "owner",
      match: (p) => p === "/settings" || (p.startsWith("/settings/") && !p.startsWith("/settings/storage/connect")),
    },
  ];
  return items.filter((i): i is NavItem => !!i);
}

export const CONNECT_HREF = "/settings/storage/connect";
export const isViewerPath = (path: string) => path.startsWith("/v/");
export const ACCOUNT_HREF = "/account";

export function isActive(item: { href: string; match?: NavItem["match"] }, path: string, search?: NavSearch) {
  return item.match ? item.match(path, search) : under(item.href)(path);
}

export async function signOut() {
  await api("/auth/signout", { body: {} });
  location.href = "/signin";
}

export const roleLabel = (role: Role) => (role === "owner" ? "Owner" : "Guest");
