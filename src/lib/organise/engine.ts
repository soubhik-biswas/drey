import { KIND_LABEL, TONE_LABEL, dateOf, orientationOf } from "./facts";
import { usesToken } from "./pattern";
import type { Action, Condition, Facet, FileFacts, Rule } from "./types";

const DAY = 86_400_000;

function localDay(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
}

const lower = (s: string) => s.normalize("NFC").toLocaleLowerCase();

export function conditionMatches(c: Condition, f: FileFacts, now: number): boolean {
  switch (c.field) {
    case "kind":
      return c.value.includes(f.kind) === (c.op === "is");
    case "extension":
      return c.value.includes(f.ext) === (c.op === "is");
    case "name": {
      const n = lower(f.name);
      const v = lower(c.value);
      if (c.op === "contains") return n.includes(v);
      if (c.op === "not-contains") return !n.includes(v);
      if (c.op === "starts-with") return n.startsWith(v);
      return n.endsWith(v) || lower(f.name.replace(/\.[^.]+$/, "")).endsWith(v);
    }
    case "size":
      return c.op === "over" ? f.size > c.value : f.size < c.value;
    case "duration":
      if (f.duration === undefined || !Number.isFinite(f.duration)) return false;
      return c.op === "over" ? f.duration > c.value : f.duration < c.value;
    case "date": {
      const t = dateOf(f);
      if (c.op === "before") return t < localDay(c.value);
      if (c.op === "after") return t >= localDay(c.value) + DAY;
      const days = Number(c.value) * DAY;
      return c.op === "older-than" ? now - t > days : now - t <= days;
    }
    case "location":
      return !!f.hasLocation === (c.op === "has");
    case "tone":
      return !!f.tone && c.value.includes(f.tone);
    case "orientation":
      return orientationOf(f.width, f.height) === c.value;
    case "screenshot":
      return !!f.screenshot === (c.op === "is");
    case "duplicate":
      return !!f.duplicateOf === (c.op === "is");
    case "similar":
      return !!f.similarOf === (c.op === "is");
    case "blurry":
      return !!f.blurry === (c.op === "is");
    case "folder":
      if (c.op === "top") return f.dir.length === 0;
      return f.dir.some((d) => lower(d) === lower(c.value ?? ""));
  }
}

export function ruleMatches(rule: Rule, f: FileFacts, now: number): boolean {
  if (!rule.enabled) return false;
  if (!rule.when.length) return true;
  return rule.match === "all" ? rule.when.every((c) => conditionMatches(c, f, now)) : rule.when.some((c) => conditionMatches(c, f, now));
}

// Rules run top to bottom and the first one that matches decides.
export function firstMatch(rules: Rule[], f: FileFacts, now: number): Rule | null {
  for (const r of rules) if (ruleMatches(r, f, now)) return r;
  return null;
}

function actionPatterns(a: Action): string[] {
  if (a.type === "move" || a.type === "copy") return [a.to, a.rename ?? ""];
  if (a.type === "rename") return [a.rename];
  return [];
}

export function facetsNeeded(rules: Rule[]): Set<Facet> {
  const need = new Set<Facet>();
  for (const r of rules) {
    if (!r.enabled) continue;
    for (const c of r.when) {
      if (c.field === "date" || c.field === "location") need.add("exif");
      if (c.field === "tone") need.add("tone");
      if (c.field === "duplicate") need.add("duplicates");
      if (c.field === "similar") need.add("duplicates").add("similar");
      if (c.field === "blurry") need.add("sharpness");
      if (c.field === "duration") need.add("duration");
      if (c.field === "orientation" || c.field === "screenshot") need.add("dimensions");
    }
    for (const p of actionPatterns(r.then)) {
      if (usesToken(p, "year", "month", "month-name", "day", "date", "camera")) need.add("exif");
      if (usesToken(p, "tone")) need.add("tone");
    }
  }
  return need;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function formatBytes(n: number): string {
  const units = ["bytes", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = n;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${i === 0 ? Math.round(v) : Number(v.toFixed(v >= 100 ? 0 : 1))} ${units[i]}`;
}

function durationText(s: number) {
  if (s < 60) return plural(Math.round(s), "second");
  if (s < 3600) return plural(Math.round(s / 60), "minute");
  return plural(Math.round(s / 3600), "hour");
}

const longDate = (iso: string) =>
  new Date(localDay(iso)).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

const listText = (items: string[], joiner = "or") =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} ${joiner} ${items[items.length - 1]}`;

export function describeCondition(c: Condition): string {
  switch (c.field) {
    case "kind":
      return `that are ${c.op === "is" ? "" : "not "}${listText(c.value.map((k) => KIND_LABEL[k].toLowerCase()))}`;
    case "extension":
      return `${c.op === "is" ? "ending in" : "not ending in"} ${listText(c.value.map((e) => "." + e))}`;
    case "name":
      return { contains: "named with", "not-contains": "not named with", "starts-with": "named starting with", "ends-with": "named ending with" }[c.op] + ` “${c.value}”`;
    case "size":
      return `${c.op === "over" ? "bigger" : "smaller"} than ${formatBytes(c.value)}`;
    case "duration":
      return `${c.op === "over" ? "longer" : "shorter"} than ${durationText(c.value)}`;
    case "date":
      if (c.op === "before") return `from before ${longDate(c.value)}`;
      if (c.op === "after") return `from after ${longDate(c.value)}`;
      return `${c.op === "older-than" ? "older than" : "from the last"} ${plural(Number(c.value), "day")}`;
    case "location":
      return c.op === "has" ? "with a location" : "without a location";
    case "tone":
      return `in ${listText(c.value.map((t) => TONE_LABEL[t].toLowerCase()))} colours`;
    case "orientation":
      return `in ${c.value} shape`;
    case "screenshot":
      return c.op === "is" ? "that are screenshots" : "that aren't screenshots";
    case "duplicate":
      return c.op === "is" ? "that are duplicate copies" : "that aren't duplicate copies";
    case "similar":
      return c.op === "is" ? "that are near-identical shots of a better photo" : "that aren't near-identical shots";
    case "blurry":
      return c.op === "is" ? "that are blurry photos" : "that are sharp photos";
    case "folder":
      return c.op === "top" ? "at the top of the folder" : `inside a folder named “${c.value}”`;
  }
}

export function describeAction(a: Action): string {
  switch (a.type) {
    case "move":
      return `move to ${a.to}${a.rename ? `, renamed “${a.rename}”` : ""}`;
    case "copy":
      return `copy to ${a.to}${a.rename ? `, renamed “${a.rename}”` : ""}`;
    case "rename":
      return `rename to “${a.rename}”`;
    case "tag":
      return `tag “${a.tag}”`;
    case "flag":
      return "flag for review";
  }
}

export function describeRule(r: Rule): string {
  const who = r.when.length ? `Files ${listText(r.when.map(describeCondition), r.match === "all" ? "and" : "or")}` : "Everything else";
  return `${who}: ${describeAction(r.then)}`;
}
