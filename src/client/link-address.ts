// Addresses on a public link name places from the shared folder down, never what sits above it.
export function linkBase(target: string, targetType: string | undefined): string {
  return targetType === "file" ? target.slice(0, target.lastIndexOf("/") + 1) : target;
}

export function linkAddress(token: string, base: string, kind: "in" | "file", key: string): string {
  const rest = key.slice(base.length);
  return rest ? `/l/${token}?${kind}=${encodeURIComponent(rest)}` : `/l/${token}`;
}

// Links copied before this change carried the whole path; they still open.
export function linkPlace(base: string, rest: string | null, whole: string | null): string | null {
  if (rest) return base + rest;
  return whole && whole.startsWith(base) ? whole : null;
}
