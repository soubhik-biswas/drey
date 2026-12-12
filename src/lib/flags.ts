// Turn a feature off or on without a release: NEXT_PUBLIC_DREY_FLAGS="-organise.reel,+organise.cloud".
const DEFAULTS = {
  organise: true,
  "organise.cloud": true,
  "organise.reel": true,
} as const;

export type Flag = keyof typeof DEFAULTS;

const overrides = new Map<string, boolean>();
for (const part of (process.env.NEXT_PUBLIC_DREY_FLAGS ?? "").split(",")) {
  const p = part.trim();
  if (p.length > 1 && (p[0] === "+" || p[0] === "-")) overrides.set(p.slice(1), p[0] === "+");
}

export function flag(name: Flag): boolean {
  return overrides.get(name) ?? DEFAULTS[name];
}
