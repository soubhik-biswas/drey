export function cn(...parts: (string | number | bigint | boolean | null | undefined)[]): string {
  return parts.filter((p): p is string => typeof p === "string" && p.length > 0).join(" ");
}
