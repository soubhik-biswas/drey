// A listing read from what Drey already knows is worth showing before the storage answers: it has things in it, or the folder was checked and found empty.
export function showsAtOnce(known: { folders: unknown[]; files: unknown[]; checkedAt: number | null; error: string | null }): boolean {
  return !known.error && (known.folders.length > 0 || known.files.length > 0 || known.checkedAt !== null);
}
