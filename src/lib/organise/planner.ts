import { firstMatch } from "./engine";
import { destinationDir, renamed, withNumber } from "./pattern";
import type { BlockedOp, FileFacts, FolderSummary, Plan, PlannedOp, Rule } from "./types";

export const pathKey = (dir: string[], name?: string) =>
  (name === undefined ? dir : [...dir, name]).join("/").normalize("NFC").toLocaleLowerCase();

export type PlanOptions = { now: number; copyInstead?: boolean; existingDirs?: string[][] };

export function makePlan(files: FileFacts[], rules: Rule[], opts: PlanOptions): Plan {
  const fileKeys = new Set<string>();
  const dirKeys = new Set<string>([""]);
  const addDir = (dir: string[]) => {
    for (let i = 1; i <= dir.length; i++) dirKeys.add(pathKey(dir.slice(0, i)));
  };
  for (const f of files) {
    fileKeys.add(pathKey(f.dir, f.name));
    addDir(f.dir);
  }
  for (const d of opts.existingDirs ?? []) addDir(d);
  const existingDirKeys = new Set(dirKeys);
  const taken = (key: string) => fileKeys.has(key) || dirKeys.has(key);

  const ops: PlannedOp[] = [];
  const blocked: BlockedOp[] = [];
  const folders = new Map<string, FolderSummary>();
  const byRule: Record<string, number> = {};
  let unmatched = 0;
  let alreadyInPlace = 0;
  let clashes = 0;

  const freeName = (dir: string[], wanted: string) => {
    if (!taken(pathKey(dir, wanted))) return { name: wanted, clash: false };
    for (let n = 1; n < 10_000; n++) {
      const name = withNumber(wanted, n);
      if (!taken(pathKey(dir, name))) return { name, clash: true };
    }
    return null;
  };

  for (const f of files) {
    const rule = firstMatch(rules, f, opts.now);
    if (!rule) {
      unmatched++;
      continue;
    }
    const a = rule.then;
    const from = { dir: f.dir, name: f.name };
    const block = (reason: string) => blocked.push({ fileId: f.id, ruleId: rule.id, name: f.name, reason });

    if (a.type === "tag" || a.type === "flag") {
      ops.push({ fileId: f.id, ruleId: rule.id, kind: a.type, from, size: f.size, ...(a.type === "tag" ? { tag: a.tag } : {}) });
      byRule[rule.id] = (byRule[rule.id] ?? 0) + 1;
      continue;
    }

    const kind = a.type === "rename" ? "rename" : opts.copyInstead ? "copy" : a.type;
    const dir = a.type === "rename" ? f.dir : destinationDir(a.to, f);
    const wanted = a.type === "rename" ? renamed(a.rename, f) : a.rename ? renamed(a.rename, f) : f.name;
    const sameDir = pathKey(dir) === pathKey(f.dir);
    if (sameDir && (kind === "copy" || pathKey([], wanted) === pathKey([], f.name))) {
      alreadyInPlace++;
      continue;
    }

    let inTheWay: string | null = null;
    for (let i = 1; i <= dir.length; i++) if (fileKeys.has(pathKey(dir.slice(0, i)))) inTheWay = dir[i - 1];
    if (inTheWay) {
      block(`A file named “${inTheWay}” is where a folder needs to go.`);
      continue;
    }
    const free = freeName(dir, wanted);
    if (!free) {
      block("Every numbered version of this name is taken.");
      continue;
    }
    if (free.clash) clashes++;
    fileKeys.add(pathKey(dir, free.name));
    addDir(dir);

    ops.push({
      fileId: f.id,
      ruleId: rule.id,
      kind: sameDir ? "rename" : kind,
      from,
      to: { dir, name: free.name },
      size: f.size,
      ...(free.clash ? { renamedForClash: true } : {}),
    });
    byRule[rule.id] = (byRule[rule.id] ?? 0) + 1;
    if (!sameDir) {
      const key = pathKey(dir);
      const s = folders.get(key);
      if (s) s.count++;
      else folders.set(key, { path: dir.join("/"), dir, count: 1, isNew: !existingDirKeys.has(key), ruleId: rule.id });
    }
  }

  const newDirs = new Set<string>();
  for (const s of folders.values()) {
    for (let i = 1; i <= s.dir.length; i++) {
      const k = pathKey(s.dir.slice(0, i));
      if (!existingDirKeys.has(k)) newDirs.add(k);
    }
  }

  return {
    ops,
    blocked,
    unmatched,
    alreadyInPlace,
    folders: [...folders.values()].sort((a, b) => b.count - a.count || a.path.localeCompare(b.path)),
    newFolders: newDirs.size,
    clashes,
    byRule,
  };
}

export function planHeadline(plan: Plan): { verb: "Move" | "Copy" | "Rename" | "Tag" | "Flag" | "Organise"; count: number } {
  const counts = new Map<string, number>();
  for (const op of plan.ops) counts.set(op.kind, (counts.get(op.kind) ?? 0) + 1);
  const total = plan.ops.length;
  if (counts.size === 1) {
    const only = [...counts.keys()][0];
    const verb = (only[0].toUpperCase() + only.slice(1)) as "Move" | "Copy" | "Rename" | "Tag" | "Flag";
    return { verb, count: total };
  }
  return { verb: "Organise", count: total };
}
