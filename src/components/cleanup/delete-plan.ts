export const CLEANUP_BATCH = 500;

export type PlannedFile = { bucketId: number; key: string; size: number };
export type DeleteBatch = { bucket: number; keys: string[]; confirm?: string };
export type DeleteLimits = { limitFiles: number; limitGb: number };

export type Listed = Pick<PlannedFile, "bucketId" | "key">;
export type Recoverable = Record<number, boolean> | undefined;

export const idOf = (f: Listed) => `${f.bucketId}:${f.key}`;

export const normalisePhrase = (v: string) => v.trim().toLowerCase().replace(/\s+/g, " ").replace(/,/g, "");

// The first file of a group is the one worth keeping, so a suggestion never marks it.
export function suggestedMarks(groups: { files: Listed[] }[]): Set<string> {
  return new Set(groups.flatMap((g) => g.files.slice(1).map(idOf)));
}

// A fresh list keeps only the marks the person made themselves; it never adds one.
export function marksStillListed(marks: Set<string>, groups: { files: Listed[] }[]): Set<string> {
  const listed = new Set(groups.flatMap((g) => g.files.map(idOf)));
  return new Set([...marks].filter((id) => listed.has(id)));
}

export function markedFiles<T extends Listed>(groups: { files: T[] }[], marks: Set<string>): T[] {
  return groups.flatMap((g) => g.files.filter((f) => marks.has(idOf(f))));
}

export function permanentCount(files: Listed[], recoverable: Recoverable) {
  return files.filter((f) => !recoverable?.[f.bucketId]).length;
}

export type DeleteGate = { kind: "none" | "open" | "count" | "phrase"; phrase: string; ready: boolean };

// What has to be typed before the delete button works, and whether it has been.
export function deleteGate(files: PlannedFile[], recoverable: Recoverable, limits: DeleteLimits | null, typed: string): DeleteGate {
  if (!files.length || !limits) return { kind: "none", phrase: "", ready: false };
  if (needsTypedConfirm(files, limits)) {
    const phrase = confirmPhrase(files.length);
    return { kind: "phrase", phrase, ready: normalisePhrase(typed) === phrase };
  }
  if (permanentCount(files, recoverable) > 0) {
    const phrase = String(files.length);
    return { kind: "count", phrase, ready: typed.replace(/[\s,]/g, "") === phrase };
  }
  return { kind: "open", phrase: "", ready: true };
}

export function confirmPhrase(files: number) {
  return `delete ${files}`;
}

export function needsTypedConfirm(files: PlannedFile[], limits: DeleteLimits) {
  const bytes = files.reduce((s, f) => s + f.size, 0);
  return files.length > limits.limitFiles || bytes > limits.limitGb * 1024 ** 3;
}

// The server checks each request on its own, so a confirmed clean-up sends each batch's own count.
export function deleteBatches(files: PlannedFile[], opts: { confirmed: boolean; size?: number }): DeleteBatch[] {
  const size = opts.size ?? CLEANUP_BATCH;
  const byBucket = new Map<number, Set<string>>();
  for (const f of files) byBucket.set(f.bucketId, (byBucket.get(f.bucketId) ?? new Set()).add(f.key));
  const out: DeleteBatch[] = [];
  for (const [bucket, set] of byBucket) {
    const keys = [...set];
    for (let i = 0; i < keys.length; i += size) {
      const part = keys.slice(i, i + size);
      out.push(opts.confirmed ? { bucket, keys: part, confirm: confirmPhrase(part.length) } : { bucket, keys: part });
    }
  }
  return out;
}
