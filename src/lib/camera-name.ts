// "NIKON CORPORATION NIKON Z 6_2" names the maker twice; keep the part from its second mention.
export function tidyCamera(name: string): string {
  const words = name.trim().split(/\s+/);
  const first = words[0]?.toLowerCase();
  const again = words.findIndex((w, i) => i > 0 && w.toLowerCase() === first);
  return again > 0 ? words.slice(again).join(" ") : words.join(" ");
}

export function tidyCameraLabel(label: string): string {
  const [name, ...rest] = label.split(" · ");
  return [tidyCamera(name), ...rest].join(" · ");
}

export function shutterLabel(seconds: number): string {
  if (seconds >= 1) return `${Number(seconds.toFixed(1))} s`;
  return `1/${Math.round(1 / seconds)} s`;
}
