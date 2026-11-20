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

export function decodeSegment(s: string): string {
  return joinSegments([s]);
}
