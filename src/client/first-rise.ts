export const FIRST_RISE = { most: 24, step: 0.012, spread: 0.18 } as const;

// Counts the leading items that start inside the window, so nothing below the fold waits to appear.
export function firstScreenful(tops: number[], windowHeight: number, most: number = FIRST_RISE.most): number {
  const limit = Math.min(tops.length, most);
  let n = 0;
  while (n < limit && tops[n] < windowHeight) n++;
  return n;
}

// The gap between items shrinks as the count grows, so the last one never starts later than the spread.
export function riseStagger(count: number): number {
  if (count < 2) return 0;
  return Math.min(FIRST_RISE.step, FIRST_RISE.spread / (count - 1));
}
