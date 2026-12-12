import type { Kind, Plan, PlannedOp } from "@/lib/organise/types";

export const KIND_HUE: Record<Kind, number> = {
  image: 205,
  raw: 190,
  video: 265,
  audio: 320,
  document: 215,
  spreadsheet: 140,
  presentation: 25,
  archive: 40,
  installer: 0,
  code: 170,
  font: 285,
  design: 340,
  other: 220,
};

export type StageCard = { key: string; dir: string[]; label: string; count: number; isNew: boolean; more?: boolean };

export const MAX_CARDS = 9;

export function stageCards(plan: Plan): { cards: StageCard[]; cardOf: Map<string, number> } {
  // With too many folders, the last card gathers the rest so the grid stays a tidy 3 × 3.
  const keep = plan.folders.length > MAX_CARDS ? MAX_CARDS - 1 : MAX_CARDS;
  const top = plan.folders.slice(0, keep);
  const rest = plan.folders.slice(keep);
  const cards: StageCard[] = top.map((f) => ({ key: f.path, dir: f.dir, label: f.dir[f.dir.length - 1] ?? "", count: f.count, isNew: f.isNew }));
  if (rest.length) {
    cards.push({ key: "\u0000more", dir: [], label: plural(rest.length, "more folder"), count: rest.reduce((a, f) => a + f.count, 0), isNew: rest.some((f) => f.isNew), more: true });
  }
  const index = new Map(top.map((f, i) => [f.path.normalize("NFC").toLocaleLowerCase(), i]));
  const cardOf = new Map<string, number>();
  for (const op of plan.ops) {
    if (!op.to || op.kind === "rename") continue;
    const i = index.get(op.to.dir.join("/").normalize("NFC").toLocaleLowerCase());
    cardOf.set(op.fileId, i ?? keep);
  }
  return { cards, cardOf };
}

export const plural = (n: number, one: string, many = one + "s") => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

export function verbFor(ops: PlannedOp[]): { verb: string; doing: string; done: string } {
  const kinds = new Set(ops.map((o) => o.kind));
  if (kinds.size === 1) {
    const k = [...kinds][0];
    if (k === "move") return { verb: "Move", doing: "Moving", done: "moved" };
    if (k === "copy") return { verb: "Copy", doing: "Copying", done: "copied" };
    if (k === "rename") return { verb: "Rename", doing: "Renaming", done: "renamed" };
    if (k === "tag") return { verb: "Tag", doing: "Tagging", done: "tagged" };
    if (k === "flag") return { verb: "Flag", doing: "Flagging", done: "flagged" };
  }
  return { verb: "Organise", doing: "Organising", done: "organised" };
}
