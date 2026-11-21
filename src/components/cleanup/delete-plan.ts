export const CLEANUP_BATCH = 500;

export type PlannedFile = { bucketId: number; key: string; size: number };
export type DeleteBatch = { bucket: number; keys: string[]; confirm?: string };
export type DeleteLimits = { limitFiles: number; limitGb: number };

export const normalisePhrase = (v: string) => v.trim().toLowerCase().replace(/\s+/g, " ").replace(/,/g, "");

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
