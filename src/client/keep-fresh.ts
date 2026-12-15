type Held<T> = { at: number; value?: T; wait?: Promise<T> };

export type Kept<T> = {
  get: (id: string, opts?: { fresh?: boolean }) => Promise<T>;
  ready: (id: string) => T | null;
  keep: (id: string, value: T) => void;
  drop: (id: string) => void;
};

// Answers stay good for a short while, so asking ahead of a press makes the press instant; a failed load is never kept.
export function keepFresh<T>(load: (id: string) => Promise<T>, { goodFor = 60_000, limit = 60, now = () => Date.now() } = {}): Kept<T> {
  const held = new Map<string, Held<T>>();
  const good = (h: Held<T> | undefined): h is Held<T> => !!h && now() - h.at <= goodFor;
  const keep = (id: string, value: T) => {
    held.delete(id);
    held.set(id, { at: now(), value });
    while (held.size > limit) held.delete(held.keys().next().value as string);
  };
  return {
    keep,
    drop: (id) => void held.delete(id),
    ready: (id) => {
      const h = held.get(id);
      return good(h) && h.value !== undefined ? h.value : null;
    },
    get: (id, opts) => {
      const h = held.get(id);
      if (!opts?.fresh && good(h)) {
        if (h.value !== undefined) return Promise.resolve(h.value);
        if (h.wait) return h.wait;
      }
      const entry: Held<T> = { at: now() };
      entry.wait = load(id).then(
        (value) => {
          if (held.get(id) === entry) keep(id, value);
          return value;
        },
        (err) => {
          if (held.get(id) === entry) held.delete(id);
          throw err;
        },
      );
      held.set(id, entry);
      return entry.wait;
    },
  };
}
