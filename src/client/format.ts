export function formatBytes(n: number | null | undefined): string {
  if (n == null) return "—";
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB", "PB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}

const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const timeFmt = new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "2-digit", hour12: true });

export function formatDate(ms: number | null | undefined): string {
  if (!ms) return "—";
  return dateFmt.format(new Date(ms));
}

export function formatDateTime(ms: number | null | undefined): string {
  if (!ms) return "—";
  return `${dateFmt.format(new Date(ms))}, ${timeFmt.format(new Date(ms))}`;
}

export function endsIn(ms: number): string {
  const days = Math.round((ms - Date.now()) / 86400_000);
  if (ms <= Date.now()) return "ended";
  if (days < 1) return "ends today";
  if (days === 1) return "ends tomorrow";
  return `ends in ${days} days`;
}

export function toDateInput(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromDateInput(value: string): number {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d, 23, 59, 59).getTime();
}

export function monthLabel(ms: number): string {
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" }).format(new Date(ms));
}

export const ROLE_LABEL: Record<string, string> = { viewer: "Viewer", uploader: "Uploader", editor: "Editor", owner: "Owner" };
export const ROLE_TEXT: Record<string, string> = {
  viewer: "Sees and downloads.",
  uploader: "Adds files, can't change or remove anything.",
  editor: "Adds, renames, moves and deletes.",
};

export function encodePath(key: string): string {
  return key
    .split("/")
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/");
}

export function folderHref(bucketName: string, prefix: string) {
  return `/b/${encodeURIComponent(bucketName)}${prefix ? "/" + encodePath(prefix) : ""}`;
}

export function fileHref(bucketName: string, key: string) {
  return `/v/${encodeURIComponent(bucketName)}/${encodePath(key)}`;
}
