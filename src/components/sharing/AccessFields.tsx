"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatEnds, fromDateInput, toDateInput } from "@/client/format";
import { deviceTimeZone, zoneLabel } from "@/client/time-zones";
import { Button, Chip, Field, Icon, Input, Select } from "@/components/ui";
import { DAY } from "./text";

export type Bucket = { id: number; name: string };

export function useBuckets() {
  const [buckets, setBuckets] = useState<Bucket[] | null>(null);
  const [error, setError] = useState("");
  const reload = () => {
    setError("");
    api<{ buckets: Bucket[] }>("/buckets").then(
      (r) => setBuckets(r.buckets),
      (e) => setError(errorText(e)),
    );
  };
  useEffect(reload, []);
  return { buckets, error, reload };
}

export function StorageField({
  buckets,
  error,
  reload,
  value,
  onChange,
  className,
}: ReturnType<typeof useBuckets> & { value: number | null; onChange: (id: number) => void; className?: string }) {
  const none = buckets !== null && buckets.length === 0;
  return (
    <Field
      label="Storage"
      className={className}
      error={error ? `Couldn't load your storage. ${error}` : undefined}
      fix={
        error && (
          <Button type="button" size="sm" variant="ghost" icon="refresh" onClick={reload}>
            Try again
          </Button>
        )
      }
      hint={
        none ? (
          <>
            Nothing connected yet. <Link href="/settings/storage/connect">Add storage</Link> first.
          </>
        ) : undefined
      }
    >
      <Select block value={value ?? ""} disabled={!buckets?.length} onChange={(e) => onChange(Number(e.target.value))}>
        {buckets === null && <option value="">{error ? "Not loaded" : "Loading storage…"}</option>}
        {none && <option value="">No storage yet</option>}
        {buckets?.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </Select>
    </Field>
  );
}

export const END_PRESETS = [1, 7, 30, 90];

export function EndsPresets({ ends, onChange }: { ends: string; onChange: (value: string) => void }) {
  const [picking, setPicking] = useState(false);
  const presetOn = (days: number) => ends === toDateInput(Date.now() + days * DAY);
  const custom = picking || !END_PRESETS.some(presetOn);
  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="mb-2 p-0 text-small font-semibold text-ink">Access ends</legend>
      <div className="flex flex-wrap items-center gap-2">
        {END_PRESETS.map((days) => (
          <Chip key={days} type="button" selected={!picking && presetOn(days)} onClick={() => (setPicking(false), onChange(toDateInput(Date.now() + days * DAY)))}>
            {days} day{days === 1 ? "" : "s"}
          </Chip>
        ))}
        <Chip type="button" icon="calendar" selected={custom} onClick={() => setPicking(true)}>
          Pick a date
        </Chip>
      </div>
      {custom && (
        <Field label="End date" labelHidden className="w-[200px] max-sm:w-full">
          <Input type="date" required value={ends} min={toDateInput(Date.now() + DAY)} onChange={(e) => onChange(e.target.value)} />
        </Field>
      )}
      <p className="flex items-start gap-2 rounded-md bg-sunken px-3 py-2 text-small text-ink" aria-live="polite">
        <Icon name="clock-end" size={16} className="mt-px shrink-0 text-muted" />
        <span>
          <span className="font-semibold">{ends ? formatEnds(fromDateInput(ends)) : "Pick an end date"}.</span>{" "}
          <span className="text-muted">Times are in {zoneLabel(deviceTimeZone())}. Every share ends; you can extend it any time.</span>
        </span>
      </p>
    </fieldset>
  );
}
