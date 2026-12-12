import { readRules } from "./language";
import { LIMITS } from "./schema";
import type { Rule } from "./types";

// The plan screen shows each rule as one row: what it catches, and the folder it goes to.

export const FOLDER_NAME_MAX = 40;

export type Destination = { kind: "folder"; name: string } | { kind: "pattern"; label: string };

const TOKEN = /\{[a-z-]+\}/;
const GROUPINGS: [string, string][] = [
  ["{tone}", "colour"],
  ["{month}", "month"],
  ["{month-name}", "month"],
  ["{date}", "date"],
  ["{day}", "date"],
  ["{year}", "year"],
  ["{kind}", "kind"],
  ["{ext}", "type"],
  ["{camera}", "camera"],
  ["{name}", "name"],
];

export function destinationOf(rule: Rule): Destination | null {
  const a = rule.then;
  if (a.type !== "move" && a.type !== "copy") return null;
  if (!TOKEN.test(a.to)) return { kind: "folder", name: a.to };
  const by = GROUPINGS.find(([token]) => a.to.includes(token))?.[1] ?? "pattern";
  const base = a.to
    .split("/")
    .filter((s) => !TOKEN.test(s))
    .join("/");
  return { kind: "pattern", label: base ? `${base}, by ${by}` : `by ${by}` };
}

export function withFolder(rule: Rule, name: string): Rule {
  const to = name.trim().slice(0, FOLDER_NAME_MAX).trim();
  if (!to || TOKEN.test(to) || (rule.then.type !== "move" && rule.then.type !== "copy")) return rule;
  return { ...rule, then: { type: "move", to } };
}

export function reorder(rules: Rule[], from: number, to: number): Rule[] {
  if (from === to || from < 0 || to < 0 || from >= rules.length || to >= rules.length) return rules;
  const next = rules.slice();
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

export type Described = { ok: true; rules: Rule[]; added: Rule[]; unknown: string[] } | { ok: false };

const EVERYTHING = /\b(everything|anything|all files|the rest)\b/i;

// Plain words become rows only when they say which files and end in a folder; renames, tags and catch-alls nobody asked for are refused.
export function addDescribed(rules: Rule[], text: string, makeId: () => string): Described {
  const added: Rule[] = [];
  const unknown: string[] = [];
  for (const reading of readRules(text, makeId)) {
    const r = reading.rule;
    if (!r || (r.then.type !== "move" && r.then.type !== "copy")) continue;
    if (!r.when.length && !EVERYTHING.test(reading.sentence)) continue;
    added.push({ ...r, then: { type: "move", to: r.then.to } });
    unknown.push(...reading.unknown);
  }
  if (!added.length) return { ok: false };
  const replaced = new Set(added.map((r) => JSON.stringify(r.when)));
  const kept = rules.filter((r) => !replaced.has(JSON.stringify(r.when)));
  return { ok: true, added, unknown: [...new Set(unknown)], rules: [...added, ...kept].slice(0, LIMITS.rules) };
}
