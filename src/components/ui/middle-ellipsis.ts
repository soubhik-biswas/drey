export function splitName(text: string, tail = 8): [string, string] | null {
  const dot = text.lastIndexOf(".");
  const ext = dot > 0 && text.length - dot <= 8 ? text.length - dot : 0;
  const keep = Math.max(tail, ext + 3);
  if (text.length <= keep + 4) return null;
  let cut = text.length - keep;
  // A space at the end of the first half is dropped by the browser, so it goes with the second.
  while (cut > 1 && text[cut - 1] === " ") cut--;
  return [text.slice(0, cut), text.slice(cut)];
}
