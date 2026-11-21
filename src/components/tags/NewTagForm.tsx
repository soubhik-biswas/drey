"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, api, errorText } from "@/client/api";
import { Button, Field, Input, Select, cn } from "@/components/ui";
import { TAG_COLOUR_NAME, TAG_SWATCH, TagDot, type TagInfo } from "./TagParts";

export type Storage = { id: number; name: string };

const COLOURS = Object.keys(TAG_SWATCH);

export function NewTagForm({
  storages,
  tags,
  onCreated,
  onOpenExisting,
  onCancel,
}: {
  storages: Storage[];
  tags: TagInfo[];
  onCreated: (t: TagInfo) => void;
  onOpenExisting: (t: TagInfo) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [bucket, setBucket] = useState(storages[0]?.id ?? 0);
  const [colour, setColour] = useState(() => COLOURS[tags.filter((t) => t.bucketId === storages[0]?.id).length % COLOURS.length]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [clash, setClash] = useState<TagInfo | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
  }, []);

  const submit = async () => {
    const clean = name.trim().replace(/\s+/g, " ");
    if (!clean) {
      setError("Give the tag a name.");
      input.current?.focus();
      return;
    }
    setBusy(true);
    setError("");
    setClash(null);
    try {
      const r = await api<{ tag: TagInfo }>("/tags", { body: { bucket, name: clean, colour } });
      onCreated(r.tag);
    } catch (err) {
      setError(errorText(err));
      if (err instanceof ApiError && err.status === 409) setClash(tags.find((t) => t.bucketId === bucket && t.name.toLowerCase() === clean.toLowerCase()) ?? null);
      input.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="mt-3 grid gap-3 rounded-md border border-line bg-paper p-3 motion-safe:animate-rise-in"
      aria-label="New tag"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") (e.preventDefault(), onCancel());
      }}
    >
      <Field
        label="Name"
        error={error}
        fix={
          clash ? (
            <Button type="button" size="sm" variant="ghost" onClick={() => onOpenExisting(clash)}>
              Open “{clash.name}”
            </Button>
          ) : undefined
        }
      >
        <Input ref={input} value={name} maxLength={40} placeholder="Receipts" onChange={(e) => (setName(e.target.value), setError(""), setClash(null))} />
      </Field>
      {storages.length > 1 && (
        <Field label="Storage" hint="A tag belongs to one storage.">
          <Select block value={String(bucket)} onChange={(e) => (setBucket(Number(e.target.value)), setError(""), setClash(null))}>
            {storages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend className="mb-1.5 p-0 text-small font-semibold text-ink">Colour</legend>
        <div
          role="radiogroup"
          aria-label="Colour"
          className="flex flex-wrap gap-1.5"
          onKeyDown={(e) => {
            const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
            if (!step) return;
            e.preventDefault();
            const next = COLOURS[(COLOURS.indexOf(colour) + step + COLOURS.length) % COLOURS.length];
            setColour(next);
            e.currentTarget.querySelector<HTMLButtonElement>(`[data-colour="${next}"]`)?.focus();
          }}
        >
          {COLOURS.map((c) => {
            const on = c === colour;
            return (
              <button
                key={c}
                type="button"
                role="radio"
                data-colour={c}
                tabIndex={on ? 0 : -1}
                aria-checked={on}
                aria-label={TAG_COLOUR_NAME[c]}
                title={TAG_COLOUR_NAME[c]}
                onClick={() => setColour(c)}
                className={cn(
                  "hit-area inline-flex size-8 items-center justify-center rounded-full border bg-surface hover:bg-sunken",
                  on ? "border-link bg-selected" : "border-line",
                )}
              >
                <TagDot colour={c} className="size-3.5" />
              </button>
            );
          })}
        </div>
      </fieldset>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" icon="plus" loading={busy}>
          {busy ? "Adding tag" : "Add tag"}
        </Button>
      </div>
    </form>
  );
}
