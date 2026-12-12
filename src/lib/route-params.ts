export function joinSegments(segments: string[] | undefined): string {
  return (segments ?? [])
    .map((s) => {
      try {
        return /%[0-9A-Fa-f]{2}/.test(s) ? decodeURIComponent(s) : s;
      } catch {
        return s;
      }
    })
    .join("/");
}

// The last part of a path is what a tab is named after: the open folder or file.
export function lastSegment(segments: string[] | undefined, fallback: string): string {
  const parts = joinSegments(segments).split("/").filter(Boolean);
  return parts[parts.length - 1] ?? fallback;
}

export function decodeSegment(s: string): string {
  return joinSegments([s]);
}
