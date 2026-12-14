export type FolderStep = { name: string; prefix: string };

export function stepsOf(prefix: string): FolderStep[] {
  const parts = prefix.split("/").filter(Boolean);
  return parts.map((name, i) => ({ name, prefix: parts.slice(0, i + 1).join("/") + "/" }));
}

export function readablePath(prefix: string): string {
  return stepsOf(prefix)
    .map((s) => s.name)
    .join(" › ");
}

export function folderName(prefix: string, storageName: string): string {
  return stepsOf(prefix).at(-1)?.name ?? storageName;
}

// Up and Down walk the list; Home and End jump to its ends.
export function nextIndex(key: string, at: number, count: number): number | null {
  if (!count) return null;
  if (key === "ArrowDown") return Math.min(count - 1, at + 1);
  if (key === "ArrowUp") return Math.max(0, at - 1);
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

export type FolderPick = { value: string | null; kept: string; picking: boolean };

// While another folder is being looked for, nothing is chosen, so the form cannot send the old one.
export function startChange(p: FolderPick): FolderPick {
  return { value: null, kept: p.value || p.kept, picking: true };
}

export function keepOld(p: FolderPick): FolderPick {
  return { value: p.kept || null, kept: p.kept, picking: false };
}

export function choose(prefix: string): FolderPick {
  return { value: prefix, kept: prefix, picking: false };
}

export function shareEverything(p: FolderPick): FolderPick {
  return { value: "", kept: p.value || p.kept, picking: false };
}
