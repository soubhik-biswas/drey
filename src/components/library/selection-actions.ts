export type TickState = "none" | "some" | "all";

// The header tick box speaks for what is on screen, not for anything selected and since hidden.
export function tickState(shown: string[], selected: ReadonlySet<string>): TickState {
  const n = shown.reduce((a, key) => a + (selected.has(key) ? 1 : 0), 0);
  return n === 0 ? "none" : n === shown.length ? "all" : "some";
}

export const tickAll = (shown: string[], state: TickState): Set<string> => (state === "all" ? new Set() : new Set(shown));

type Can = { share?: boolean; star?: boolean; modify?: boolean };

// A share is made for one thing at a time.
export const shareTarget = (keys: string[], can: Can): string | null => (can.share && keys.length === 1 ? keys[0] : null);

// "Unstar" only when every selected item is starred; a mixed selection gets the rest starred.
export function starChoice(keys: string[], starred: (key: string) => boolean, can: Can): "star" | "unstar" | null {
  if (!can.star || !keys.length) return null;
  return keys.every(starred) ? "unstar" : "star";
}

export const starTargets = (keys: string[], starred: (key: string) => boolean, choice: "star" | "unstar"): string[] => keys.filter((key) => starred(key) !== (choice === "star"));

// Tags belong to files, so folders in the selection are left out.
export const tagTargets = (keys: string[], can: Can): string[] => (can.modify ? keys.filter((key) => !key.endsWith("/")) : []);

// How much of the selection carries a tag: all of it, part of it, or none.
export function tagSpread(tagId: number, keys: string[], tagsOf: Record<string, number[] | undefined>): TickState {
  const n = keys.reduce((a, key) => a + (tagsOf[key]?.includes(tagId) ? 1 : 0), 0);
  return n === 0 ? "none" : n === keys.length ? "all" : "some";
}

// When the bar is short of room, spare actions fold into More from the end, and More takes a slot of its own.
export function fitBar<T extends { spare?: boolean }>(actions: T[], slots: number): { inline: T[]; overflow: T[] } {
  if (actions.length <= slots) return { inline: actions, overflow: [] };
  let fold = actions.length - (slots - 1);
  const folded = new Set<T>();
  for (let i = actions.length - 1; i >= 0 && fold > 0; i--) {
    if (!actions[i].spare) continue;
    folded.add(actions[i]);
    fold--;
  }
  return { inline: actions.filter((a) => !folded.has(a)), overflow: actions.filter((a) => folded.has(a)) };
}

// Runs a task for every item, a few at a time, so a large selection never floods the server.
export async function eachFew<T>(items: T[], atOnce: number, task: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await task(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, worker));
}
