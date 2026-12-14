import type { IconName } from "@/components/ui";
import { api } from "@/client/api";
import { formatBytes } from "@/client/format";

export type Role = "owner" | "guest";
export type Me = { name: string; role: Role; email: string };
export type StorageItem = { id: number; name: string; reachable: boolean; bytes: number };

export function storageSummary(storage: StorageItem[]): { size: string; where: string; trouble: string | null } | null {
  if (!storage.length) return null;
  const down = storage.filter((s) => !s.reachable).length;
  return {
    size: formatBytes(storage.reduce((a, s) => a + s.bytes, 0)),
    where: storage.length > 1 ? `Across ${storage.length} storage connections` : `In ${storage[0].name}`,
    trouble: !down ? null : storage.length === 1 ? "Can’t be reached right now" : `${down} of ${storage.length} can’t be reached`,
  };
}

export type GroupId = "files" | "photos" | "sharing" | "protect" | "manage";

export type NavItem = {
  href: string;
  label: string;
  short: string;
  icon: IconName;
  group: GroupId;
  match?: (path: string) => boolean;
};

export const NAV_GROUPS: { id: GroupId; label: string }[] = [
  { id: "files", label: "Files" },
  { id: "photos", label: "Photos" },
  { id: "sharing", label: "Sharing" },
  { id: "protect", label: "Protect" },
  { id: "manage", label: "Manage" },
];

export const GROUP_TONE: Record<GroupId, { icon: string; pill: string; dot: string }> = {
  files: { icon: "text-group-files", pill: "bg-group-files-tint", dot: "bg-group-files" },
  photos: { icon: "text-group-photos", pill: "bg-group-photos-tint", dot: "bg-group-photos" },
  sharing: { icon: "text-group-sharing", pill: "bg-group-sharing-tint", dot: "bg-group-sharing" },
  protect: { icon: "text-group-protect", pill: "bg-group-protect-tint", dot: "bg-group-protect" },
  manage: { icon: "text-group-manage", pill: "bg-group-manage-tint", dot: "bg-group-manage" },
};

// The page you are on is told apart by weight and a small bar, not by colour alone.
export function currentMark(active: boolean, group?: GroupId): { label: string; bar: string | null } {
  if (!active) return { label: "font-medium text-muted", bar: null };
  return { label: "font-semibold text-ink", bar: group ? GROUP_TONE[group].dot : "bg-ink" };
}

const under = (href: string) => (path: string) => path === href || path.startsWith(href + "/");

export function navItems(role: Role): NavItem[] {
  const owner = role === "owner";
  const items: (NavItem | false)[] = [
    { href: "/home", label: "Home", short: "Home", icon: "home", group: "files" },
    owner
      ? { href: "/library", label: "Library", short: "Library", icon: "files", group: "files", match: (p) => p === "/library" || p.startsWith("/b/") }
      : { href: "/shared", label: "Shared with you", short: "Shared", icon: "shared", group: "files", match: (p) => p === "/shared" || p.startsWith("/shared/") || p.startsWith("/b/") },
    { href: "/starred", label: "Starred", short: "Starred", icon: "star", group: "files" },
    { href: "/tags", label: "Tags and smart folders", short: "Tags", icon: "tag", group: "files" },
    owner && { href: "/deleted", label: "Recently deleted", short: "Deleted", icon: "trash", group: "files" },
    { href: "/photos", label: "Photos", short: "Photos", icon: "photos", group: "photos", match: (p) => p === "/photos" || (p.startsWith("/photos/") && !p.startsWith("/photos/search")) },
    { href: "/memories", label: "Memories", short: "Memories", icon: "sparkle", group: "photos" },
    { href: "/places", label: "Places", short: "Places", icon: "pin-map", group: "photos" },
    { href: "/albums", label: "Albums", short: "Albums", icon: "album", group: "photos" },
    owner && { href: "/shares", label: "Sharing", short: "Sharing", icon: "share", group: "sharing" },
    owner && { href: "/people", label: "People", short: "People", icon: "group", group: "sharing" },
    owner && { href: "/access", label: "Access review", short: "Access", icon: "shield-check", group: "sharing" },
    owner && { href: "/vault", label: "Vault", short: "Vault", icon: "vault", group: "protect" },
    { href: "/backup", label: "Phone backup", short: "Backup", icon: "backup", group: "protect" },
    owner && { href: "/cleanup", label: "Clean up", short: "Clean up", icon: "broom", group: "manage" },
    owner && { href: "/cost", label: "Cost", short: "Cost", icon: "coin", group: "manage" },
    owner && { href: "/moves", label: "Pending moves", short: "Moves", icon: "hourglass", group: "manage" },
    owner && { href: "/activity", label: "Activity", short: "Activity", icon: "activity", group: "manage" },
    owner && {
      href: "/settings",
      label: "Settings",
      short: "Settings",
      icon: "settings",
      group: "manage",
      match: (p) => p === "/settings" || p.startsWith("/settings/"),
    },
  ];
  return items.filter((i): i is NavItem => !!i);
}

export function navGroups(role: Role): { id: GroupId; label: string; items: NavItem[] }[] {
  const items = navItems(role);
  return NAV_GROUPS.map((g) => ({ ...g, items: items.filter((i) => i.group === g.id) })).filter((g) => g.items.length > 0);
}

// Pages that have one home outside the sidebar: the search box, the bell, and a tab of Sharing.
export function otherPages(role: Role): { href: string; label: string; icon: IconName }[] {
  return [
    { href: "/search", label: "Search", icon: "search" },
    { href: "/notifications", label: "Notifications", icon: "bell" },
    ...(role === "owner" ? [{ href: "/shares?tab=requests", label: "File requests", icon: "inbox-in" as IconName }] : []),
  ];
}

// On a phone, Upload floats only where adding files is the point of the page. Folders and albums bring their own button.
export const uploadFloatsOn = (path: string) => path === "/photos";

export const CONNECT_HREF = "/settings/storage/connect";
export const isViewerPath = (path: string) => path.startsWith("/v/");
export const ACCOUNT_HREF = "/account";

export function isActive(item: { href: string; match?: NavItem["match"] }, path: string) {
  return item.match ? item.match(path) : under(item.href)(path);
}

export function groupOfPath(path: string, role: Role): GroupId | null {
  return navItems(role).find((i) => isActive(i, path))?.group ?? null;
}

export async function signOut() {
  await api("/auth/signout", { body: {} });
  location.href = "/signin";
}

export const roleLabel = (role: Role) => (role === "owner" ? "Owner" : "Guest");
