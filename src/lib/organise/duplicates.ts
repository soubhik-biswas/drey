import type { FileFacts } from "./types";

// Two files can only be copies of each other if they are the same size, so only those are worth hashing.
export function hashCandidates(files: FileFacts[]): Set<string> {
  const bySize = new Map<number, FileFacts[]>();
  for (const f of files) {
    if (f.size <= 0) continue;
    const list = bySize.get(f.size);
    if (list) list.push(f);
    else bySize.set(f.size, [f]);
  }
  const out = new Set<string>();
  for (const list of bySize.values()) if (list.length > 1) for (const f of list) out.add(f.id);
  return out;
}

const plainest = (a: FileFacts, b: FileFacts) => a.id.length - b.id.length || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// Marks every copy but one in each group of identical files; the one with the shortest path counts as the original.
export function markDuplicates(files: FileFacts[], hashes: ReadonlyMap<string, string>): number {
  const groups = new Map<string, FileFacts[]>();
  for (const f of files) {
    delete f.duplicateOf;
    const hash = hashes.get(f.id);
    if (!hash || f.size <= 0) continue;
    const key = `${f.size}:${hash}`;
    const list = groups.get(key);
    if (list) list.push(f);
    else groups.set(key, [f]);
  }
  let marked = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    list.sort(plainest);
    for (const f of list.slice(1)) {
      f.duplicateOf = list[0].id;
      marked++;
    }
  }
  return marked;
}
