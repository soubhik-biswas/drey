"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatBytes } from "@/client/format";
import { Banner, Button, Field, IconButton, InlinePanel, Input, Menu, Select, Spinner, toast, type MenuEntry } from "@/components/ui";
import { MatchList, type MatchItem } from "./MatchList";
import { TagChip, type TagInfo } from "./TagParts";
import { WherePicker, placeText, type Place } from "./WherePicker";

export type Where = { bucket: number; prefix: string };
export type Rules = { tags?: number[]; kind?: string; nameContains?: string; modifiedWithinDays?: number; sizeOver?: number; where?: Where };
export type SmartFolder = { id: number; name: string; rules: Rules; place?: Place | null; count: number; bytes: number; createdAt: number; updatedAt: number };
type RuleKey = keyof Rules;

export const KIND_OPTIONS: { value: string; label: string; noun: [string, string] }[] = [
  { value: "image", label: "Photos", noun: ["photo", "photos"] },
  { value: "video", label: "Videos", noun: ["video", "videos"] },
  { value: "audio", label: "Audio", noun: ["audio file", "audio files"] },
  { value: "pdf", label: "PDFs", noun: ["PDF", "PDFs"] },
  { value: "text", label: "Text and code", noun: ["text file", "text files"] },
  { value: "document", label: "Documents", noun: ["document", "documents"] },
  { value: "archive", label: "Zip files", noun: ["zip file", "zip files"] },
  { value: "other", label: "Other files", noun: ["file", "files"] },
];

const WITHIN_OPTIONS = [
  { value: 7, label: "the last 7 days" },
  { value: 30, label: "the last 30 days" },
  { value: 90, label: "the last 3 months" },
  { value: 365, label: "the last year" },
  { value: 730, label: "the last 2 years" },
];

const MB = 1024 ** 2;
const SIZE_OPTIONS = [
  { value: 10 * MB, label: "10 MB" },
  { value: 100 * MB, label: "100 MB" },
  { value: 500 * MB, label: "500 MB" },
  { value: 1024 * MB, label: "1 GB" },
  { value: 10 * 1024 * MB, label: "10 GB" },
];

const RULE_LABEL: Record<RuleKey, string> = {
  kind: "File type",
  tags: "Tags",
  nameContains: "Name",
  modifiedWithinDays: "Changed",
  sizeOver: "Size",
  where: "Where",
};

const RULE_ORDER: RuleKey[] = ["tags", "kind", "nameContains", "modifiedWithinDays", "sizeOver", "where"];

const DEFAULTS: Rules = { tags: [], kind: "video", nameContains: "", modifiedWithinDays: 30, sizeOver: 1024 * MB };

export function countLabel(total: number, bytes: number, kind?: string) {
  const noun = KIND_OPTIONS.find((k) => k.value === kind)?.noun ?? ["file", "files"];
  return `${total.toLocaleString("en-GB")} ${total === 1 ? noun[0] : noun[1]} · ${formatBytes(bytes)}`;
}

function cleanRules(rules: Rules, active: RuleKey[]): Rules | null {
  const out: Rules = {};
  for (const k of active) {
    if (k === "tags" && rules.tags?.length) out.tags = rules.tags;
    if (k === "kind" && rules.kind) out.kind = rules.kind;
    if (k === "nameContains" && rules.nameContains?.trim()) out.nameContains = rules.nameContains.trim();
    if (k === "modifiedWithinDays" && rules.modifiedWithinDays) out.modifiedWithinDays = rules.modifiedWithinDays;
    if (k === "sizeOver" && rules.sizeOver !== undefined) out.sizeOver = rules.sizeOver;
    if (k === "where" && rules.where) out.where = rules.where;
  }
  return Object.keys(out).length ? out : null;
}

function RuleRow({ label, verb, onRemove, children }: { label: string; verb: string; onRemove: () => void; children: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-2 border-t border-line py-2.5 first:border-t-0">
      <span className="inline-flex h-7 items-center rounded-full border border-line-strong bg-surface px-2.5 text-small font-medium text-ink">{label}</span>
      <span className="text-small text-muted">{verb}</span>
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</span>
      <IconButton icon="close" label={`Remove the ${label.toLowerCase()} rule`} variant="ghost" dense onClick={onRemove} />
    </li>
  );
}

export function SmartFolderEditor({
  folder,
  tags,
  onSaved,
  onDeleted,
  onCancel,
}: {
  folder: SmartFolder | null;
  tags: TagInfo[];
  onSaved: (f: SmartFolder) => void;
  onDeleted: (id: number) => void;
  onCancel: () => void;
}) {
  const startRules = folder?.rules ?? {};
  const [name, setName] = useState(folder?.name ?? "");
  const [rules, setRules] = useState<Rules>({ ...DEFAULTS, ...startRules });
  const [active, setActive] = useState<RuleKey[]>(folder ? RULE_ORDER.filter((k) => startRules[k] !== undefined) : ["kind", "where"]);
  const [place, setPlace] = useState<Place | null>(folder?.place ?? null);
  const [picking, setPicking] = useState(false);
  const [preview, setPreview] = useState<{ items: MatchItem[]; total: number; bytes: number } | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [nameError, setNameError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);

  const payload = useMemo(() => cleanRules(rules, active), [rules, active]);
  const payloadKey = JSON.stringify(payload);
  const tagMap = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);
  const savedKey = folder ? JSON.stringify(cleanRules({ ...DEFAULTS, ...folder.rules }, RULE_ORDER.filter((k) => folder.rules[k] !== undefined))) : "";
  const dirty = !folder || name.trim() !== folder.name || payloadKey !== savedKey;

  useEffect(() => {
    if (!folder) nameInput.current?.focus();
  }, [folder]);

  useEffect(() => {
    if (!payload) {
      setPreview(null);
      setPreviewError("");
      return;
    }
    let live = true;
    setPreviewing(true);
    const t = setTimeout(() => {
      api<{ items: MatchItem[]; total: number; bytes: number }>("/smart-folders/preview", { body: { rules: payload } }).then(
        (r) => {
          if (!live) return;
          setPreview(r);
          setPreviewError("");
          setPreviewing(false);
        },
        (err) => {
          if (!live) return;
          setPreviewError(errorText(err));
          setPreviewing(false);
        },
      );
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // payloadKey stands in for payload so a new object with the same rules doesn't refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payloadKey, attempt]);

  const set = <K extends RuleKey>(k: K, v: Rules[K]) => setRules((r) => ({ ...r, [k]: v }));
  const remove = (k: RuleKey) => {
    setActive((a) => a.filter((x) => x !== k));
    if (k === "where") setPicking(false);
  };
  const whereLabel = place ? placeText(place) : rules.where ? "A storage that isn’t connected any more" : "Anywhere";
  const pickPlace = (p: Place | null) => {
    setPlace(p);
    set("where", p ? { bucket: p.bucketId, prefix: p.prefix } : undefined);
    setPicking(false);
  };
  const add = (k: RuleKey) => setActive((a) => [...a, k]);
  const unused = RULE_ORDER.filter((k) => !active.includes(k));
  const addItems: MenuEntry[] = unused.map((k) => ({ label: RULE_LABEL[k], onSelect: () => add(k) }));

  const save = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError("Give the smart folder a name.");
      nameInput.current?.focus();
      return;
    }
    if (!payload) return;
    setSaving(true);
    setSaveError("");
    try {
      const body = { name: trimmed, rules: payload };
      const r = folder
        ? await api<{ folder: SmartFolder }>(`/smart-folders/${folder.id}`, { method: "PATCH", body })
        : await api<{ folder: SmartFolder }>("/smart-folders", { body });
      toast.ok(folder ? "Smart folder saved" : `Saved “${r.folder.name}”`);
      onSaved(r.folder);
    } catch (err) {
      setSaveError(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  const destroy = async () => {
    if (!folder) return;
    setDeleting(true);
    setSaveError("");
    try {
      await api(`/smart-folders/${folder.id}`, { method: "DELETE" });
      toast.ok(`Deleted “${folder.name}”`);
      onDeleted(folder.id);
    } catch (err) {
      setSaveError(errorText(err));
      setDeleting(false);
    }
  };

  const tagRule = (
    <>
      {(rules.tags ?? []).map((id) => {
        const t = tagMap.get(id);
        return t ? <TagChip key={id} tag={t} onRemove={() => set("tags", (rules.tags ?? []).filter((x) => x !== id))} /> : null;
      })}
      {tags.some((t) => !rules.tags?.includes(t.id)) ? (
        <Select
          size="sm"
          aria-label="Add a tag to this rule"
          value=""
          onChange={(e) => {
            const id = Number(e.target.value);
            if (id) set("tags", [...(rules.tags ?? []), id]);
          }}
        >
          <option value="">{rules.tags?.length ? "Add another tag" : "Pick a tag"}</option>
          {tags
            .filter((t) => !rules.tags?.includes(t.id))
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
        </Select>
      ) : (
        !tags.length && <span className="text-small text-muted">No tags yet. Add them from a file’s details.</span>
      )}
    </>
  );

  return (
    <div>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Name" error={nameError} className="min-w-0 flex-1 basis-56">
          <Input
            ref={nameInput}
            value={name}
            maxLength={60}
            placeholder="Big videos"
            onChange={(e) => (setName(e.target.value), setNameError(""))}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), void save())}
          />
        </Field>
        {folder ? (
          <Button type="button" variant="ghost" icon="trash" onClick={() => setConfirmDelete(true)} disabled={confirmDelete}>
            Delete
          </Button>
        ) : (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>

      {confirmDelete && folder && (
        <InlinePanel
          className="mt-3"
          tone="warn"
          title={`Delete “${folder.name}”?`}
          description="Only the smart folder goes. The files in it stay where they are."
          onClose={() => setConfirmDelete(false)}
          footer={
            <>
              <Button type="button" onClick={() => setConfirmDelete(false)}>
                Keep it
              </Button>
              <Button type="button" variant="danger" loading={deleting} onClick={destroy}>
                Delete smart folder
              </Button>
            </>
          }
        />
      )}

      <h3 className="mt-5 text-label tracking-[0.06em] text-muted uppercase">Files that match all of these</h3>
      <ul className="mt-1">
        {active.map((k) => {
          if (k === "kind")
            return (
              <RuleRow key={k} label="Type" verb="is" onRemove={() => remove(k)}>
                <Select size="sm" aria-label="File type" value={rules.kind} onChange={(e) => set("kind", e.target.value)}>
                  {KIND_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </RuleRow>
            );
          if (k === "tags")
            return (
              <RuleRow key={k} label="Tags" verb="has all of" onRemove={() => remove(k)}>
                {tagRule}
              </RuleRow>
            );
          if (k === "nameContains")
            return (
              <RuleRow key={k} label="Name" verb="contains" onRemove={() => remove(k)}>
                <Input className="h-8 max-w-60" aria-label="Name contains" maxLength={100} placeholder="receipt" value={rules.nameContains} onChange={(e) => set("nameContains", e.target.value)} />
              </RuleRow>
            );
          if (k === "where")
            return (
              <RuleRow key={k} label="Where" verb="in" onRemove={() => remove(k)}>
                <Button
                  type="button"
                  size="sm"
                  icon={place ? "folder" : "globe"}
                  iconEnd="chev-d"
                  aria-expanded={picking}
                  aria-label={`Where: ${whereLabel}. Change`}
                  onClick={() => setPicking((v) => !v)}
                  className="max-w-full min-w-0"
                >
                  <span className={place ? "min-w-0 font-mono text-small ellipsis" : "min-w-0 ellipsis"}>{whereLabel}</span>
                </Button>
                {picking && <WherePicker value={place} onPick={pickPlace} onClose={() => setPicking(false)} />}
              </RuleRow>
            );
          if (k === "modifiedWithinDays")
            return (
              <RuleRow key={k} label="Changed" verb="in" onRemove={() => remove(k)}>
                <Select size="sm" aria-label="Changed in" value={String(rules.modifiedWithinDays)} onChange={(e) => set("modifiedWithinDays", Number(e.target.value))}>
                  {WITHIN_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </RuleRow>
            );
          return (
            <RuleRow key={k} label="Size" verb="over" onRemove={() => remove(k)}>
              <Select size="sm" aria-label="Size over" value={String(rules.sizeOver)} onChange={(e) => set("sizeOver", Number(e.target.value))}>
                {SIZE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </RuleRow>
          );
        })}
      </ul>
      {!active.length && <p className="py-2 text-body text-muted">Add a rule to choose which files show up here.</p>}
      {unused.length > 0 && <Menu trigger={<Button type="button" size="sm" variant="ghost" icon="plus">Add a rule</Button>} items={addItems} align="start" />}

      <div className="sticky bottom-[calc(var(--bottombar-height)+var(--safe-bottom)+8px)] z-10 -mx-1 mt-4 flex flex-wrap items-center gap-3 rounded-md bg-surface px-1 py-2 md:static md:bg-transparent">
        <p className="min-w-0 flex-1 text-body font-semibold text-ink" aria-live="polite">
          {!payload ? (
            <span className="font-normal text-muted">No rules yet</span>
          ) : preview ? (
            <span key={preview.total} className="inline-block motion-safe:animate-rise-in">
              {countLabel(preview.total, preview.bytes, payload.kind)}
            </span>
          ) : (
            <span className="font-normal text-muted">{previewError ? "Couldn’t count the files" : "Counting…"}</span>
          )}
          {previewing && preview && <Spinner size={14} className="ml-2 align-[-2px] text-muted" />}
        </p>
        <Button type="button" variant="primary" size="sm" loading={saving} disabled={!payload || !dirty || deleting} onClick={save}>
          Save smart folder
        </Button>
      </div>
      {saveError && (
        <Banner
          tone="bad"
          className="mt-2"
          action={
            <Button type="button" size="sm" onClick={save}>
              Try again
            </Button>
          }
        >
          {saveError}
        </Banner>
      )}

      <div className="mt-3">
        {previewError ? (
          <Banner
            tone="bad"
            action={
              <Button type="button" size="sm" onClick={() => setAttempt((a) => a + 1)}>
                Try again
              </Button>
            }
          >
            {previewError}
          </Banner>
        ) : payload ? (
          <MatchList result={preview} tags={tagMap} emptyTitle="No files match yet" emptyText="Try fewer rules, or a wider size or date." />
        ) : null}
      </div>
    </div>
  );
}
