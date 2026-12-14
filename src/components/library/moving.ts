import { ApiError } from "@/client/api";

export type Move = { keys: string[]; dest: string };

const inside = (key: string, folder: string) => folder.endsWith("/") && key.startsWith(folder);

export const beingMoved = (key: string, running: readonly Move[]): boolean => running.some((m) => m.keys.some((k) => k === key || inside(key, k)));

// Also refused: a folder that holds something on the move, and the folder a move is going to.
export const canCarry = (keys: string[], running: readonly Move[]): boolean =>
  !keys.some((key) => beingMoved(key, running) || running.some((m) => inside(m.dest, key) || m.keys.some((k) => inside(k, key))));

// Nothing may be dropped into a folder that is itself on its way somewhere else.
export const canLandIn = (dest: string, running: readonly Move[]): boolean => !beingMoved(dest, running);

// Where the items that did move ended up, when the server stopped a move part way.
export function movedBefore(err: unknown): string[] {
  const to = err instanceof ApiError ? err.data?.to : null;
  return Array.isArray(to) ? to.filter((k): k is string => typeof k === "string") : [];
}

type Held = Move & { bucket: number };

export function createMoving() {
  let held: readonly Held[] = [];
  const subs = new Set<() => void>();
  const set = (next: Held[]) => {
    held = next;
    for (const fn of subs) fn();
  };
  return {
    get: () => held,
    subscribe(fn: () => void) {
      subs.add(fn);
      return () => {
        subs.delete(fn);
      };
    },
    hold(bucket: number, keys: string[], dest: string): () => void {
      const mine = { bucket, keys, dest };
      set([...held, mine]);
      return () => set(held.filter((m) => m !== mine));
    },
  };
}

let shared: ReturnType<typeof createMoving> | undefined;
// Kept outside the page so a move is still known after opening another folder.
export const moving = () => (shared ??= createMoving());
