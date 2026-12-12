import { KINDS, TONES, type Action, type Condition, type Rule, type RulePack } from "./types";
import { unknownTokens } from "./pattern";

export const LIMITS = { rules: 50, conditions: 10, text: 200, list: 40, name: 80 } as const;

type Obj = Record<string, unknown>;
type Result<T> = { ok: true; value: T } | { ok: false; errors: string[] };

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

class Problems {
  list: string[] = [];
  add(where: string, msg: string) {
    this.list.push(`${where}: ${msg}`);
  }
}

function onlyKeys(o: Obj, allowed: string[], where: string, p: Problems) {
  for (const k of Object.keys(o)) if (!allowed.includes(k)) p.add(where, `"${k}" isn't something a rule can have`);
}

function text(v: unknown, where: string, p: Problems, opts: { min?: number; max?: number } = {}): string | null {
  if (typeof v !== "string") return p.add(where, "should be text"), null;
  const s = v.trim();
  if (s.length < (opts.min ?? 1)) return p.add(where, "can't be empty"), null;
  if (s.length > (opts.max ?? LIMITS.text)) return p.add(where, `is longer than ${opts.max ?? LIMITS.text} characters`), null;
  return s;
}

function num(v: unknown, where: string, p: Problems, min = 0): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min) return p.add(where, `should be a number of at least ${min}`), null;
  return v;
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], where: string, p: Problems): T | null {
  if (typeof v !== "string" || !(allowed as readonly string[]).includes(v)) return p.add(where, `should be one of ${allowed.join(", ")}`), null;
  return v as T;
}

function listOf<T extends string>(v: unknown, allowed: readonly T[] | null, where: string, p: Problems): T[] | null {
  if (!Array.isArray(v) || v.length === 0) return p.add(where, "should list at least one value"), null;
  if (v.length > LIMITS.list) return p.add(where, `can list at most ${LIMITS.list} values`), null;
  const out: T[] = [];
  for (const item of v) {
    if (allowed) {
      const ok = oneOf(item, allowed, where, p);
      if (ok) out.push(ok);
    } else {
      const s = text(item, where, p, { max: 16 });
      if (s) out.push(s.replace(/^\./, "").toLowerCase() as T);
    }
  }
  return out.length === v.length ? [...new Set(out)] : null;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function condition(v: unknown, where: string, p: Problems): Condition | null {
  if (!isObj(v)) return p.add(where, "should be a condition"), null;
  const field = v.field;
  const bad = p.list.length;
  let c: Condition | null = null;
  switch (field) {
    case "kind": {
      onlyKeys(v, ["field", "op", "value"], where, p);
      const op = oneOf(v.op, ["is", "is-not"] as const, where, p);
      const value = listOf(v.value, KINDS, where, p);
      if (op && value) c = { field, op, value };
      break;
    }
    case "extension": {
      onlyKeys(v, ["field", "op", "value"], where, p);
      const op = oneOf(v.op, ["is", "is-not"] as const, where, p);
      const value = listOf<string>(v.value, null, where, p);
      if (op && value) c = { field, op, value };
      break;
    }
    case "name": {
      onlyKeys(v, ["field", "op", "value"], where, p);
      const op = oneOf(v.op, ["contains", "not-contains", "starts-with", "ends-with"] as const, where, p);
      const value = text(v.value, where, p);
      if (op && value) c = { field, op, value };
      break;
    }
    case "size":
    case "duration": {
      onlyKeys(v, ["field", "op", "value"], where, p);
      const op = oneOf(v.op, ["over", "under"] as const, where, p);
      const value = num(v.value, where, p);
      if (op && value !== null) c = { field, op, value };
      break;
    }
    case "date": {
      onlyKeys(v, ["field", "op", "value"], where, p);
      const op = oneOf(v.op, ["before", "after", "older-than", "newer-than"] as const, where, p);
      if (op === "before" || op === "after") {
        const value = typeof v.value === "string" && DATE.test(v.value) && !Number.isNaN(Date.parse(v.value)) ? v.value : null;
        if (!value) p.add(where, "should be a date like 2026-01-31");
        else c = { field, op, value };
      } else if (op) {
        const value = num(v.value, where, p, 1);
        if (value !== null) c = { field, op, value: Math.round(value) };
      }
      break;
    }
    case "location":
      onlyKeys(v, ["field", "op"], where, p);
      if (oneOf(v.op, ["has", "missing"] as const, where, p)) c = { field, op: v.op as "has" | "missing" };
      break;
    case "screenshot":
    case "duplicate":
    case "similar":
    case "blurry":
      onlyKeys(v, ["field", "op"], where, p);
      if (oneOf(v.op, ["is", "is-not"] as const, where, p)) c = { field, op: v.op as "is" | "is-not" };
      break;
    case "tone": {
      onlyKeys(v, ["field", "op", "value"], where, p);
      const value = listOf(v.value, TONES, where, p);
      if (oneOf(v.op, ["is"] as const, where, p) && value) c = { field, op: "is", value };
      break;
    }
    case "orientation": {
      onlyKeys(v, ["field", "op", "value"], where, p);
      const value = oneOf(v.value, ["portrait", "landscape", "square"] as const, where, p);
      if (oneOf(v.op, ["is"] as const, where, p) && value) c = { field, op: "is", value };
      break;
    }
    case "folder": {
      onlyKeys(v, ["field", "op", "value"], where, p);
      const op = oneOf(v.op, ["top", "inside"] as const, where, p);
      if (op === "top") c = { field, op };
      else if (op) {
        const value = text(v.value, where, p);
        if (value) c = { field, op, value };
      }
      break;
    }
    default:
      p.add(where, `"${String(field)}" isn't a condition this version understands`);
  }
  return p.list.length === bad ? c : null;
}

function pattern(v: unknown, where: string, p: Problems): string | null {
  const s = text(v, where, p);
  if (s === null) return null;
  const unknown = unknownTokens(s);
  if (unknown.length) return p.add(where, `doesn't know {${unknown.join("}, {")}}`), null;
  return s;
}

function action(v: unknown, where: string, p: Problems): Action | null {
  if (!isObj(v)) return p.add(where, "should say what to do"), null;
  const bad = p.list.length;
  let a: Action | null = null;
  switch (v.type) {
    case "move":
    case "copy": {
      onlyKeys(v, ["type", "to", "rename"], where, p);
      const to = pattern(v.to, `${where} destination`, p);
      const rename = v.rename === undefined ? undefined : pattern(v.rename, `${where} new name`, p);
      if (to && rename !== null) a = rename ? { type: v.type, to, rename } : { type: v.type, to };
      break;
    }
    case "rename": {
      onlyKeys(v, ["type", "rename"], where, p);
      const rename = pattern(v.rename, `${where} new name`, p);
      if (rename) a = { type: "rename", rename };
      break;
    }
    case "tag": {
      onlyKeys(v, ["type", "tag"], where, p);
      const tag = text(v.tag, `${where} tag`, p, { max: 40 });
      if (tag) a = { type: "tag", tag };
      break;
    }
    case "flag":
      onlyKeys(v, ["type"], where, p);
      a = { type: "flag" };
      break;
    default:
      p.add(where, `"${String(v.type)}" isn't an action this version understands`);
  }
  return p.list.length === bad ? a : null;
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;

function rule(v: unknown, where: string, p: Problems): Rule | null {
  if (!isObj(v)) return p.add(where, "should be a rule"), null;
  const bad = p.list.length;
  onlyKeys(v, ["id", "name", "enabled", "match", "when", "then"], where, p);
  const id = typeof v.id === "string" && ID.test(v.id) ? v.id : null;
  if (!id) p.add(where, "needs a short id of letters, numbers, - or _");
  const name = text(v.name, `${where} name`, p, { max: LIMITS.name });
  const enabled = v.enabled === undefined ? true : v.enabled;
  if (typeof enabled !== "boolean") p.add(where, "enabled should be true or false");
  const match = v.match === undefined ? "all" : oneOf(v.match, ["all", "any"] as const, where, p);
  const whenRaw = v.when ?? [];
  const when: Condition[] = [];
  if (!Array.isArray(whenRaw)) p.add(where, "conditions should be a list");
  else if (whenRaw.length > LIMITS.conditions) p.add(where, `can have at most ${LIMITS.conditions} conditions`);
  else whenRaw.forEach((c, i) => {
    const ok = condition(c, `${where} condition ${i + 1}`, p);
    if (ok) when.push(ok);
  });
  const then = action(v.then, `${where} action`, p);
  if (p.list.length !== bad || !id || !name || !match || !then) return null;
  return { id, name, enabled: enabled as boolean, match, when, then };
}

export function validateRule(v: unknown): Result<Rule> {
  const p = new Problems();
  const r = rule(v, "Rule", p);
  return r ? { ok: true, value: r } : { ok: false, errors: p.list };
}

export function validatePack(v: unknown): Result<RulePack> {
  const p = new Problems();
  if (!isObj(v)) return { ok: false, errors: ["This isn't a rule pack."] };
  onlyKeys(v, ["version", "name", "rules"], "Pack", p);
  if (v.version !== 1) p.add("Pack", "was made by a newer version; version 1 is supported");
  const name = text(v.name, "Pack name", p, { max: LIMITS.name });
  const rules: Rule[] = [];
  if (!Array.isArray(v.rules)) p.add("Pack", "should have a list of rules");
  else if (v.rules.length > LIMITS.rules) p.add("Pack", `can have at most ${LIMITS.rules} rules`);
  else v.rules.forEach((r, i) => {
    const ok = rule(r, `Rule ${i + 1}`, p);
    if (ok) rules.push(ok);
  });
  const ids = new Set(rules.map((r) => r.id));
  if (ids.size !== rules.length) p.add("Pack", "has two rules with the same id");
  if (p.list.length || !name) return { ok: false, errors: p.list };
  return { ok: true, value: { version: 1, name, rules } };
}
