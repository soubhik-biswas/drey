"use client";

import { useId, useMemo, useState } from "react";
import { Button, Chip, Field, IconButton, Input, Segmented, Select, Banner } from "@/components/ui";
import { KIND_LABEL, TONE_LABEL } from "@/lib/organise/facts";
import { TOKENS, TOKEN_HELP } from "@/lib/organise/pattern";
import { validateRule } from "@/lib/organise/schema";
import { KINDS, TONES, type Action, type Condition, type ConditionField, type Rule } from "@/lib/organise/types";

const FIELDS: { value: ConditionField; label: string }[] = [
  { value: "kind", label: "Kind" },
  { value: "extension", label: "Extension" },
  { value: "name", label: "Name" },
  { value: "size", label: "Size" },
  { value: "date", label: "Date" },
  { value: "screenshot", label: "Screenshot" },
  { value: "duplicate", label: "Duplicate copy" },
  { value: "similar", label: "Similar shot" },
  { value: "blurry", label: "Blurry" },
  { value: "location", label: "Location" },
  { value: "tone", label: "Colour" },
  { value: "orientation", label: "Shape" },
  { value: "duration", label: "Video length" },
  { value: "folder", label: "Where it is" },
];

const OPS: Record<ConditionField, { value: string; label: string }[]> = {
  kind: [{ value: "is", label: "is" }, { value: "is-not", label: "is not" }],
  extension: [{ value: "is", label: "is" }, { value: "is-not", label: "is not" }],
  name: [{ value: "contains", label: "contains" }, { value: "not-contains", label: "doesn't contain" }, { value: "starts-with", label: "starts with" }, { value: "ends-with", label: "ends with" }],
  size: [{ value: "over", label: "is bigger than" }, { value: "under", label: "is smaller than" }],
  date: [{ value: "older-than", label: "is older than" }, { value: "newer-than", label: "is from the last" }, { value: "before", label: "is before" }, { value: "after", label: "is after" }],
  screenshot: [{ value: "is", label: "is a screenshot" }, { value: "is-not", label: "isn't a screenshot" }],
  duplicate: [{ value: "is", label: "is a duplicate copy" }, { value: "is-not", label: "isn't a duplicate copy" }],
  similar: [{ value: "is", label: "is a weaker shot of the same moment" }, { value: "is-not", label: "is the best shot or one of a kind" }],
  blurry: [{ value: "is", label: "is blurry" }, { value: "is-not", label: "is sharp" }],
  location: [{ value: "has", label: "has a location" }, { value: "missing", label: "has no location" }],
  tone: [{ value: "is", label: "is" }],
  orientation: [{ value: "is", label: "is" }],
  duration: [{ value: "over", label: "is longer than" }, { value: "under", label: "is shorter than" }],
  folder: [{ value: "top", label: "is at the top level" }, { value: "inside", label: "is inside a folder named" }],
};

function freshCondition(field: ConditionField): Condition {
  switch (field) {
    case "kind":
      return { field, op: "is", value: ["image"] };
    case "extension":
      return { field, op: "is", value: ["pdf"] };
    case "name":
      return { field, op: "contains", value: "invoice" };
    case "size":
      return { field, op: "over", value: 100_000_000 };
    case "date":
      return { field, op: "older-than", value: 365 };
    case "location":
      return { field, op: "has" };
    case "tone":
      return { field, op: "is", value: ["warm"] };
    case "orientation":
      return { field, op: "is", value: "portrait" };
    case "screenshot":
    case "duplicate":
    case "similar":
    case "blurry":
      return { field, op: "is" };
    case "duration":
      return { field, op: "over", value: 60 };
    case "folder":
      return { field, op: "top" };
  }
}

const UNITS = [
  { value: "1000", label: "KB" },
  { value: "1000000", label: "MB" },
  { value: "1000000000", label: "GB" },
];

function ConditionRow({ c, onChange, onRemove, index }: { c: Condition; onChange: (c: Condition) => void; onRemove: () => void; index: number }) {
  const set = (patch: object) => onChange({ ...c, ...patch } as Condition);
  const n = index + 1;
  let value: React.ReactNode = null;
  if (c.field === "kind" || c.field === "tone") {
    const all = c.field === "kind" ? KINDS : TONES;
    const label = (v: string) => (c.field === "kind" ? KIND_LABEL[v as keyof typeof KIND_LABEL] : TONE_LABEL[v as keyof typeof TONE_LABEL]);
    const chosen = c.value as string[];
    value = (
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Condition ${n} values`}>
        {all.map((v) => (
          <Chip
            key={v}
            selected={chosen.includes(v)}
            aria-pressed={chosen.includes(v)}
            onClick={() => {
              const next = chosen.includes(v) ? chosen.filter((x) => x !== v) : [...chosen, v];
              if (next.length) set({ value: next });
            }}
          >
            {label(v)}
          </Chip>
        ))}
      </div>
    );
  } else if (c.field === "extension") {
    value = <Input aria-label={`Condition ${n} extensions`} defaultValue={c.value.join(", ")} placeholder="pdf, docx" onChange={(e) => set({ value: e.target.value.split(/[\s,]+/).map((x) => x.replace(/^\./, "").toLowerCase()).filter(Boolean) })} />;
  } else if (c.field === "name" || (c.field === "folder" && c.op === "inside")) {
    value = <Input aria-label={`Condition ${n} text`} value={c.value ?? ""} onChange={(e) => set({ value: e.target.value })} />;
  } else if (c.field === "size") {
    const unit = c.value >= 1e9 && c.value % 1e9 === 0 ? 1e9 : c.value >= 1e6 && c.value % 1e6 === 0 ? 1e6 : 1e3;
    value = (
      <div className="flex gap-2">
        <Input aria-label={`Condition ${n} size`} type="number" min={0} step="any" value={String(c.value / unit)} onChange={(e) => set({ value: Math.max(0, Math.round(Number(e.target.value) * unit)) })} className="w-28" />
        <Select aria-label={`Condition ${n} unit`} value={String(unit)} onChange={(e) => set({ value: Math.round((c.value / unit) * Number(e.target.value)) })}>
          {UNITS.map((u) => (
            <option key={u.value} value={u.value}>
              {u.label}
            </option>
          ))}
        </Select>
      </div>
    );
  } else if (c.field === "date") {
    value =
      c.op === "before" || c.op === "after" ? (
        <Input aria-label={`Condition ${n} date`} type="date" value={String(c.value)} onChange={(e) => e.target.value && set({ value: e.target.value })} className="w-44" />
      ) : (
        <div className="flex items-center gap-2">
          <Input aria-label={`Condition ${n} days`} type="number" min={1} value={String(c.value)} onChange={(e) => set({ value: Math.max(1, Math.round(Number(e.target.value))) })} className="w-24" />
          <span className="text-body text-muted">days</span>
        </div>
      );
  } else if (c.field === "duration") {
    value = (
      <div className="flex items-center gap-2">
        <Input aria-label={`Condition ${n} seconds`} type="number" min={0} value={String(c.value)} onChange={(e) => set({ value: Math.max(0, Number(e.target.value)) })} className="w-24" />
        <span className="text-body text-muted">seconds</span>
      </div>
    );
  } else if (c.field === "orientation") {
    value = (
      <Select aria-label={`Condition ${n} shape`} value={c.value} onChange={(e) => set({ value: e.target.value })}>
        <option value="portrait">Portrait</option>
        <option value="landscape">Landscape</option>
        <option value="square">Square</option>
      </Select>
    );
  }

  return (
    <li className="flex flex-wrap items-start gap-2 rounded-md bg-paper p-2">
      <Select aria-label={`Condition ${n}`} size="sm" value={c.field} onChange={(e) => onChange(freshCondition(e.target.value as ConditionField))}>
        {FIELDS.map((f) => (
          <option key={f.value} value={f.value}>
            {f.label}
          </option>
        ))}
      </Select>
      <Select
        aria-label={`Condition ${n} test`}
        size="sm"
        value={c.op}
        onChange={(e) => {
          const op = e.target.value;
          if (c.field === "date") set(op === "before" || op === "after" ? { op, value: new Date().toISOString().slice(0, 10) } : { op, value: 30 });
          else if (c.field === "folder") onChange(op === "top" ? { field: "folder", op: "top" } : { field: "folder", op: "inside", value: "Downloads" });
          else set({ op });
        }}
      >
        {OPS[c.field].map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
      {value && <div className="min-w-0 flex-1 basis-48">{value}</div>}
      <IconButton icon="close" label={`Remove condition ${n}`} dense variant="ghost" onClick={onRemove} />
    </li>
  );
}

type ActionKind = Action["type"];

export function RuleEditor({ rule, onSave, onCancel }: { rule: Rule; onSave: (r: Rule) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState<Rule>(() => structuredClone(rule));
  const [touched, setTouched] = useState(false);
  const id = useId();
  const checked = useMemo(() => validateRule(draft), [draft]);
  const update = (patch: Partial<Rule>) => {
    setTouched(true);
    setDraft((d) => ({ ...d, ...patch }));
  };
  const a = draft.then;
  const setAction = (next: Action) => update({ then: next });
  const pattern = a.type === "move" || a.type === "copy" ? a.to : a.type === "rename" ? a.rename : "";
  const insert = (token: string) => {
    if (a.type === "move" || a.type === "copy") setAction({ ...a, to: (a.to.replace(/\/$/, "") + "/{" + token + "}").replace(/^\//, "") });
    else if (a.type === "rename") setAction({ ...a, rename: `${a.rename} {${token}}`.trim() });
  };

  return (
    <form
      className="mt-3 space-y-4 border-t border-line pt-4"
      aria-label={`Edit ${rule.name}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (checked.ok) onSave(checked.value);
        else setTouched(true);
      }}
    >
      <Field label="Rule name" htmlFor={`${id}-name`}>
        <Input id={`${id}-name`} value={draft.name} maxLength={80} onChange={(e) => update({ name: e.target.value })} />
      </Field>
      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-small font-semibold">When a file</p>
          {draft.when.length > 1 && (
            <Segmented
              aria-label="How conditions combine"
              value={draft.match}
              onValueChange={(m) => update({ match: m })}
              options={[
                { value: "all", label: "Matches all" },
                { value: "any", label: "Matches any" },
              ]}
            />
          )}
        </div>
        {draft.when.length ? (
          <ul className="space-y-2">
            {draft.when.map((c, i) => (
              <ConditionRow
                key={i}
                index={i}
                c={c}
                onChange={(next) => update({ when: draft.when.map((x, j) => (j === i ? next : x)) })}
                onRemove={() => update({ when: draft.when.filter((_, j) => j !== i) })}
              />
            ))}
          </ul>
        ) : (
          <p className="rounded-md bg-paper p-2 text-body text-muted">Any file. Rules above this one get first pick.</p>
        )}
        <Button type="button" size="sm" variant="ghost" icon="plus" className="mt-2" disabled={draft.when.length >= 10} onClick={() => update({ when: [...draft.when, freshCondition("kind")] })}>
          Add a condition
        </Button>
      </div>
      <div className="space-y-3">
        <Field label="Then" htmlFor={`${id}-action`}>
          <Select
            id={`${id}-action`}
            value={a.type}
            onChange={(e) => {
              const t = e.target.value as ActionKind;
              if (t === "move" || t === "copy") setAction({ type: t, to: a.type === "move" || a.type === "copy" ? a.to : "{kind}" });
              else if (t === "rename") setAction({ type: t, rename: "{date} {name}" });
              else if (t === "tag") setAction({ type: t, tag: draft.name.slice(0, 40) || "Sorted" });
              else setAction({ type: "flag" });
            }}
          >
            <option value="move">Move it into a folder</option>
            <option value="copy">Copy it into a folder</option>
            <option value="rename">Rename it where it is</option>
            <option value="tag">Tag it (in Drey storage)</option>
            <option value="flag">Flag it for review</option>
          </Select>
        </Field>
        {(a.type === "move" || a.type === "copy" || a.type === "rename") && (
          <Field
            label={a.type === "rename" ? "New name" : "Folder"}
            htmlFor={`${id}-pattern`}
            hint={a.type === "rename" ? "The extension is always kept." : "Use / for folders inside folders. Folders are made inside the one you chose."}
          >
            <Input
              id={`${id}-pattern`}
              value={pattern}
              onChange={(e) => (a.type === "rename" ? setAction({ ...a, rename: e.target.value }) : setAction({ ...a, to: e.target.value }))}
              className="font-mono"
            />
          </Field>
        )}
        {(a.type === "move" || a.type === "copy" || a.type === "rename") && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Insert a detail">
            {TOKENS.map((t) => (
              <Chip key={t} title={TOKEN_HELP[t]} onClick={() => insert(t)}>
                {`{${t}}`}
              </Chip>
            ))}
          </div>
        )}
        {(a.type === "move" || a.type === "copy") && (
          <Field label="Also rename to" htmlFor={`${id}-rename`} optional hint="Leave empty to keep the name.">
            <Input id={`${id}-rename`} value={a.rename ?? ""} placeholder="{date} {name}" onChange={(e) => setAction(e.target.value ? { ...a, rename: e.target.value } : { type: a.type, to: a.to })} className="font-mono" />
          </Field>
        )}
        {a.type === "tag" && (
          <Field label="Tag" htmlFor={`${id}-tag`} hint="Tags are saved when you organise files in your Drey storage. On a computer folder they are listed but not saved.">
            <Input id={`${id}-tag`} value={a.tag} maxLength={40} onChange={(e) => setAction({ type: "tag", tag: e.target.value })} />
          </Field>
        )}
      </div>
      {touched && !checked.ok && (
        <Banner tone="bad" title="This rule needs a fix">
          <ul className="list-disc pl-4">
            {checked.errors.slice(0, 4).map((e) => (
              <li key={e}>{e.replace(/^Rule[^:]*: /, "")}</li>
            ))}
          </ul>
        </Banner>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={!checked.ok}>
          Save rule
        </Button>
      </div>
    </form>
  );
}
