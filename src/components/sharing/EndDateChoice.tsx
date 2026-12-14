"use client";

import { useState } from "react";
import { formatEnds, fromDateInput, toDateInput } from "@/client/format";
import { Button, Chip, Field, Icon, Input } from "@/components/ui";
import { DAY, EXTEND_STEPS, extendBy, extendLabel } from "./text";

export function EndDateChoice({ label, endsAt, busy, onSave }: { label: string; endsAt: number; busy: boolean; onSave: (endsAt: number) => Promise<boolean> }) {
  const [choice, setChoice] = useState<number | "date" | null>(null);
  const [date, setDate] = useState(toDateInput(endsAt));
  const [saved, setSaved] = useState(endsAt);
  // A change made elsewhere moves the saved date; drop the stale draft with it.
  if (saved !== endsAt) {
    setSaved(endsAt);
    setChoice(null);
    setDate(toDateInput(endsAt));
  }
  const picked = choice === "date" ? (date && date !== toDateInput(endsAt) ? fromDateInput(date) : null) : choice === null ? null : extendBy(endsAt, choice);

  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="mb-2 p-0 text-small font-semibold text-ink">{label}</legend>
      <div className="flex flex-wrap items-center gap-2">
        {EXTEND_STEPS.map((days) => (
          <Chip key={days} type="button" selected={choice === days} onClick={() => setChoice(choice === days ? null : days)}>
            {extendLabel(days)}
          </Chip>
        ))}
        <Chip type="button" icon="calendar" selected={choice === "date"} onClick={() => setChoice(choice === "date" ? null : "date")}>
          Pick a date
        </Chip>
      </div>
      {choice === "date" && (
        <Field label="End date" labelHidden className="w-[200px] max-sm:w-full">
          <Input type="date" value={date} min={toDateInput(Date.now() + DAY)} onChange={(e) => setDate(e.target.value)} />
        </Field>
      )}
      <p className="flex items-start gap-2 rounded-md bg-sunken px-3 py-2 text-small text-ink" aria-live="polite">
        <Icon name="clock-end" size={16} className="mt-px shrink-0 text-muted" />
        <span>
          <span className="font-semibold">{formatEnds(picked ?? endsAt)}.</span>{" "}
          <span className="text-muted">{picked ? "Not saved yet." : "Add time or pick a date to change it."}</span>
        </span>
      </p>
      <div>
        <Button
          type="button"
          disabled={!picked}
          loading={busy}
          onClick={async () => {
            if (picked && (await onSave(picked))) setChoice(null);
          }}
        >
          Save end date
        </Button>
      </div>
    </fieldset>
  );
}
