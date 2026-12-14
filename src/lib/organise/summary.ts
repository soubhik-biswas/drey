import { plural } from "@/client/format";
import { hashCandidates } from "./duplicates";
import { formatBytes } from "./engine";
import { pathKey } from "./planner";
import type { FileFacts, Plan } from "./types";

// Every number and sentence the plan, progress and result screens show, worked out from the real folder.

export type Mode = "move" | "copy";

export const WORDS: Record<Mode, { verb: string; doing: string; done: string; tag: string }> = {
  move: { verb: "Move", doing: "Moving", done: "moved", tag: "Moved" },
  copy: { verb: "Copy", doing: "Copying", done: "copied", tag: "Copied" },
};

export const count = (n: number) => Math.round(n).toLocaleString("en-GB");
export { plural } from "@/client/format";

export type FolderStats = { files: number; photos: number; videos: number; duplicates: number; inDuplicates: number };

export function folderStats(files: FileFacts[]): FolderStats {
  const s: FolderStats = { files: files.length, photos: 0, videos: 0, duplicates: 0, inDuplicates: 0 };
  for (const f of files) {
    if (f.kind === "image" || f.kind === "raw") s.photos++;
    else if (f.kind === "video") s.videos++;
    if (f.duplicateOf) {
      s.duplicates++;
      s.inDuplicates += f.size;
    }
  }
  return s;
}

export const formatSpace = (bytes: number) => (bytes > 0 ? formatBytes(bytes) : "0 MB");

// The copies are only set aside, so their size is never called space that will be freed.
export const DUPLICATE_SPACE = { label: "In duplicates", note: "Space taken by exact copies. They are kept; removing them is a separate step you choose later." };

export type PlanCounts = { moved: number; folders: number; fresh: number; stay: number };

export function planCounts(plan: Plan, totalFiles: number): PlanCounts {
  const moved = plan.ops.filter((o) => o.kind === "move" || o.kind === "copy").length;
  return { moved, folders: plan.folders.length, fresh: plan.folders.filter((f) => f.isNew).length, stay: Math.max(0, totalFiles - moved) };
}

export function planSentence(c: PlanCounts, mode: Mode): string {
  const { verb } = WORDS[mode];
  if (!c.moved) return `Nothing to ${verb.toLowerCase()} with these rules`;
  const fresh = c.fresh === c.folders ? ", all new" : c.fresh ? `, ${count(c.fresh)} new` : "";
  return `${verb} ${plural(c.moved, "file")} into ${plural(c.folders, "folder")}${fresh}`;
}

export function staySentence(c: PlanCounts): string {
  if (!c.stay) return "Duplicates are kept, never deleted";
  return `${plural(c.stay, "file")} ${c.stay === 1 ? "stays where it is" : "stay where they are"} · duplicates are kept, never deleted`;
}

export const goLabel = (c: PlanCounts, mode: Mode) => (c.moved ? `${WORDS[mode].verb} files` : "Switch on a rule first");

export const seconds = (ms: number) => `${(Math.max(0, ms) / 1000).toFixed(1)} s`;

export function doneNote(renamed: number, duplicatesMoved: number): string {
  const parts: string[] = [];
  if (renamed > 0) parts.push(`${plural(renamed, "name")} ${renamed === 1 ? "was" : "were"} taken, so ${renamed === 1 ? "that file was" : "those files were"} saved as “name (1).jpg”.`);
  parts.push(duplicatesMoved > 0 ? `The ${plural(duplicatesMoved, "duplicate")} ${duplicatesMoved === 1 ? "is in its" : "are in their"} own folder; nothing was deleted. Removing ${duplicatesMoved === 1 ? "it" : "them"} is a separate step you choose later.` : "Nothing was deleted.");
  return parts.join(" ");
}

export function confirmText(mode: Mode, done: number, foldersMade: number): string {
  if (mode === "copy") return `Remove all ${plural(done, "copy", "copies")}${foldersMade ? ` and the ${plural(foldersMade, "new folder")}` : ""}?`;
  const back = done === 1 ? "Put the file back where it was?" : `Put all ${plural(done, "file")} back where they were?`;
  return foldersMade ? `${back} The ${plural(foldersMade, "new folder")} will be removed.` : back;
}

export const TILE_MAX = 96;

type Look = "screenshot" | "photo" | "video" | "document" | "other";

function lookOf(f: FileFacts): Look {
  if (f.screenshot) return "screenshot";
  if (f.kind === "image" || f.kind === "raw") return "photo";
  if (f.kind === "video") return "video";
  if (f.kind === "document" || f.kind === "spreadsheet" || f.kind === "presentation") return "document";
  return "other";
}

const spread = <T,>(list: T[], n: number): T[] => (list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.floor((i * list.length) / n)]));

// The files shown as prints on the stage: every look gets a share, and a few likely copies are always in.
export function pickTiles(files: FileFacts[], max = TILE_MAX): FileFacts[] {
  if (files.length <= max) return files;
  const chosen = new Set<FileFacts>();
  const sameSize = hashCandidates(files);
  const bySize = new Map<number, FileFacts[]>();
  for (const f of files) if (sameSize.has(f.id)) bySize.set(f.size, [...(bySize.get(f.size) ?? []), f]);
  // Small groups first: two files of one size are far more likely to be copies than two hundred.
  for (const group of [...bySize.values()].sort((a, b) => a.length - b.length).slice(0, 6)) chosen.add(group[group.length - 1]);
  const groups = new Map<Look, FileFacts[]>();
  for (const f of files) {
    if (chosen.has(f)) continue;
    const look = lookOf(f);
    const list = groups.get(look);
    if (list) list.push(f);
    else groups.set(look, [f]);
  }
  const room = max - chosen.size;
  const rest = files.length - chosen.size;
  const shares = [...groups.values()].map((list) => ({ list, n: Math.min(list.length, Math.max(3, Math.floor((list.length / rest) * room))) }));
  let over = shares.reduce((a, s) => a + s.n, 0) - room;
  for (const s of shares.slice().sort((a, b) => b.n - a.n)) {
    if (over <= 0) break;
    const cut = Math.min(over, Math.max(0, s.n - 1));
    s.n -= cut;
    over -= cut;
  }
  for (const s of shares.slice().sort((a, b) => b.list.length - a.list.length)) {
    if (over >= 0) break;
    const add = Math.min(-over, s.list.length - s.n);
    s.n += add;
    over += add;
  }
  for (const s of shares) for (const f of spread(s.list, s.n)) chosen.add(f);
  return files.filter((f) => chosen.has(f));
}

export type StageCard = { name: string; total: number; isNew: boolean };
export type StageModel = { cards: StageCard[]; dests: number[]; weights: number[]; moved: number; stay: number };

export const CARD_MAX = 12;

// What the stage draws: a card per destination folder, and for each print the card it flies to and how many files it stands for.
export function stageModel(plan: Plan, tileIds: string[], totalFiles: number, ruleOrder: string[]): StageModel {
  const rank = new Map(ruleOrder.map((id, i) => [id, i]));
  const folders = plan.folders.slice().sort((a, b) => (rank.get(a.ruleId) ?? 0) - (rank.get(b.ruleId) ?? 0) || b.count - a.count || a.path.localeCompare(b.path));
  const keep = folders.length > CARD_MAX ? CARD_MAX - 1 : folders.length;
  const cards: StageCard[] = folders.slice(0, keep).map((f) => ({ name: f.path, total: f.count, isNew: f.isNew }));
  const extra = folders.slice(keep);
  if (extra.length) cards.push({ name: `${count(extra.length)} more folders`, total: extra.reduce((a, f) => a + f.count, 0), isNew: extra.some((f) => f.isNew) });
  const cardOf = new Map(folders.map((f, i) => [pathKey(f.dir), Math.min(i, keep)]));
  const destOf = new Map<string, number>();
  for (const op of plan.ops) if (op.to && (op.kind === "move" || op.kind === "copy")) destOf.set(op.fileId, cardOf.get(pathKey(op.to.dir)) ?? -1);
  const dests = tileIds.map((id) => destOf.get(id) ?? -1);
  const perCard = cards.map(() => 0);
  for (const d of dests) if (d >= 0) perCard[d]++;
  const given = cards.map(() => 0);
  const weights = dests.map((d) => {
    if (d < 0) return 0;
    const base = Math.floor(cards[d].total / perCard[d]);
    const w = given[d] < cards[d].total % perCard[d] ? base + 1 : base;
    given[d]++;
    return w;
  });
  const moved = cards.reduce((a, c) => a + c.total, 0);
  return { cards, dests, weights, moved, stay: Math.max(0, totalFiles - moved) };
}
