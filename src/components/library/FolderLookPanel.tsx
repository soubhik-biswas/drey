"use client";

import { useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { Button, Field, Icon, InlinePanel, Input, cn } from "@/components/ui";
import { FOLDER_COLOR_NAMES, FOLDER_EMOJI, lastEmoji, lookWords } from "./folder-look";
import type { FolderColor, FolderLook } from "./types";

const SWATCH: Record<FolderColor, string> = {
  files: "bg-group-files",
  photos: "bg-group-photos",
  sharing: "bg-group-sharing",
  protect: "bg-group-protect",
  manage: "bg-group-manage",
};

const COLORS = Object.keys(FOLDER_COLOR_NAMES) as FolderColor[];

const choiceClass =
  "flex min-h-10 cursor-pointer items-center gap-2 rounded-md border border-line bg-surface px-3 text-small font-medium text-ink transition-colors duration-(--duration-instant) ease-drey hover:bg-sunken has-checked:border-link has-checked:bg-selected has-focus-visible:focus-ring pointer-coarse:min-h-11";

export function FolderLookPanel({
  bucketId,
  folderKey,
  name,
  look,
  onChange,
  onClose,
}: {
  bucketId: number;
  folderKey: string;
  name: string;
  look: FolderLook;
  onChange: (look: FolderLook) => void;
  onClose: () => void;
}) {
  const [shown, setShown] = useState(look);
  const [said, setSaid] = useState("");
  const [error, setError] = useState("");
  const [other, setOther] = useState(look.emoji && !FOLDER_EMOJI.includes(look.emoji) ? look.emoji : "");
  const saved = useRef(look);
  const seq = useRef(0);

  // The choice shows at once; only the answer to the latest request is kept.
  const save = async (next: FolderLook) => {
    const mine = ++seq.current;
    setShown(next);
    setError("");
    try {
      const r = await api<{ look: FolderLook }>("/folders/look", { body: { bucket: bucketId, key: folderKey, color: next.color ?? null, emoji: next.emoji ?? null } });
      saved.current = r.look;
      onChange(r.look);
      if (mine !== seq.current) return;
      setShown(r.look);
      setSaid(lookWords(name, r.look));
    } catch (err) {
      if (mine !== seq.current) return;
      setShown(saved.current);
      setSaid("");
      setError(errorText(err));
    }
  };

  const typed = (text: string) => {
    if (!text.trim()) {
      setOther("");
      if (shown.emoji && !FOLDER_EMOJI.includes(shown.emoji)) void save({ ...shown, emoji: undefined });
      return;
    }
    const emoji = lastEmoji(text);
    if (!emoji) {
      setError("Type or paste an emoji, like 🌻.");
      return;
    }
    setOther(emoji);
    void save({ ...shown, emoji });
  };

  return (
    <InlinePanel
      title={`Colour and emoji for ${name}`}
      description="Only how the folder looks in Drey changes. Nothing in your storage is renamed or moved."
      icon="palette"
      onClose={onClose}
      footer={
        <>
          <Button type="button" icon="restore" onClick={() => (setOther(""), void save({}))}>
            Back to plain
          </Button>
          <Button type="button" icon="check" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        <fieldset className="min-w-0">
          <legend className="mb-1.5 text-small font-semibold text-ink">Colour</legend>
          <div className="flex flex-wrap gap-2">
            {COLORS.map((c) => (
              <label key={c} className={choiceClass}>
                <input
                  type="radio"
                  name={`look-color-${folderKey}`}
                  className="sr-only"
                  checked={shown.color === c}
                  onChange={() => void save({ ...shown, color: c })}
                  {...(look.color === c || (!look.color && c === COLORS[0]) ? { "data-autofocus": "" } : {})}
                />
                <span aria-hidden="true" className={cn("size-4 shrink-0 rounded-full", SWATCH[c])} />
                {FOLDER_COLOR_NAMES[c]}
              </label>
            ))}
            <label className={choiceClass}>
              <input type="radio" name={`look-color-${folderKey}`} className="sr-only" checked={!shown.color} onChange={() => void save({ ...shown, color: undefined })} />
              <span aria-hidden="true" className="size-4 shrink-0 rounded-full border border-line-strong bg-surface" />
              No colour
            </label>
          </div>
        </fieldset>
        <div className="min-w-0">
          <p id={`look-emoji-${folderKey}`} className="mb-1.5 text-small font-semibold text-ink">
            Emoji
          </p>
          <div role="group" aria-labelledby={`look-emoji-${folderKey}`} className="flex flex-wrap items-end gap-2">
            {FOLDER_EMOJI.map((e) => {
              const on = shown.emoji === e;
              return (
                <button
                  key={e}
                  type="button"
                  aria-pressed={on}
                  aria-label={e}
                  onClick={() => (setOther(""), void save({ ...shown, emoji: on ? undefined : e }))}
                  className={cn(
                    "inline-flex size-10 items-center justify-center rounded-md border text-[20px] leading-none transition-colors duration-(--duration-instant) ease-drey pointer-coarse:size-11",
                    on ? "border-link bg-selected" : "border-line bg-surface hover:bg-sunken",
                  )}
                >
                  <span aria-hidden="true">{e}</span>
                </button>
              );
            })}
            <Field label="Another emoji" labelHidden className="w-24">
              <Input value={other} onChange={(e) => typed(e.target.value)} placeholder="Other" autoComplete="off" inputClassName="text-center" />
            </Field>
          </div>
        </div>
        <div aria-live="polite" className="min-h-5 text-small">
          {error ? (
            <p role="alert" className="flex items-center gap-2 text-bad">
              <Icon name="error" size={16} />
              {error}
            </p>
          ) : (
            said && (
              <p className="flex items-center gap-2 text-muted">
                <Icon name="check" size={16} className="text-ok" />
                {said}
              </p>
            )
          )}
        </div>
      </div>
    </InlinePanel>
  );
}
