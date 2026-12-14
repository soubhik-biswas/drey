"use client";

import { useState } from "react";
import { errorText } from "@/client/api";
import { Button, Field, Input } from "@/components/ui";
import { PLACE_NAME_MAX, autoNameKind, savePlace, type Place } from "./place";

export function RenamePlace({
  place,
  onSaved,
  onCancel,
  primary = false,
}: {
  place: Place;
  onSaved: (p: Place) => void;
  onCancel: () => void;
  primary?: boolean;
}) {
  const [name, setName] = useState(place.name);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const trimmed = name.trim();
  const tooLong = trimmed.length > PLACE_NAME_MAX;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (tooLong) return;
    setSaving(true);
    setError("");
    try {
      onSaved(await savePlace(place.id, { name: trimmed || null }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} onKeyDown={(e) => e.key === "Escape" && onCancel()} className="flex flex-col gap-3">
      <Field
        label="Place name"
        hint={tooLong ? undefined : `Leave it empty to use the ${autoNameKind(place)}, ${place.autoName}.`}
        error={tooLong ? `Keep it to ${PLACE_NAME_MAX} characters or fewer.` : error || undefined}
        fix={
          tooLong ? (
            <Button type="button" size="sm" variant="ghost" onClick={() => setName(trimmed.slice(0, PLACE_NAME_MAX))}>
              Shorten it
            </Button>
          ) : error ? (
            <Button type="submit" size="sm" variant="ghost">
              Try again
            </Button>
          ) : undefined
        }
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={PLACE_NAME_MAX + 20} placeholder={place.autoName} />
      </Field>
      <div className="flex flex-wrap items-center gap-2 max-sm:flex-col-reverse max-sm:items-stretch">
        <Button type="submit" variant={primary ? "primary" : "default"} size={primary ? "default" : "sm"} loading={saving} disabled={tooLong}>
          {saving ? "Saving" : "Save name"}
        </Button>
        <Button type="button" variant="ghost" size={primary ? "default" : "sm"} onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
