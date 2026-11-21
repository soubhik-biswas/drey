"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatDate, formatDay, fromDateInput, toDateInput } from "@/client/format";
import { Banner, Button, Checkbox, Dialog, Field, Input, Mascot, Skeleton, toast } from "@/components/ui";

type LockStatus = { available: boolean; until: number | null; mode: string | null; reason: string | null };

const DAY = 86400_000;

export function LockDialog({ bucketId, fileKey, name, onClose, onDone }: { bucketId: number; fileKey: string; name: string; onClose: () => void; onDone: () => void }) {
  const [s, setS] = useState<LockStatus | null>(null);
  const [loadError, setLoadError] = useState("");
  const [date, setDate] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = () => {
    setLoadError("");
    api<LockStatus>(`/storage/lock?bucket=${bucketId}&key=${encodeURIComponent(fileKey)}`).then(
      (r) => {
        setS(r);
        setDate(toDateInput(r.until ? r.until + 365 * DAY : Date.now() + 365 * DAY));
      },
      (err) => setLoadError(errorText(err)),
    );
  };

  useEffect(load, [bucketId, fileKey]);

  const until = date ? fromDateInput(date) : NaN;
  const minDate = toDateInput(Math.max(Date.now() + DAY, s?.until ?? 0));
  const dateError = !date
    ? "Pick a date."
    : !Number.isFinite(until) || until < Date.now() + DAY - 1
      ? "Pick a date after today."
      : s?.until && until < s.until
        ? `It’s already locked until ${formatDay(s.until)}. Pick that date or later.`
        : "";

  async function submit() {
    setBusy(true);
    setError("");
    try {
      await api("/storage/lock", { body: { bucket: bucketId, key: fileKey, until } });
      toast.ok(`Locked until ${formatDay(until)}`);
      onDone();
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const ready = !!s?.available;
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Lock until a date"
      description={name}
      footer={
        <>
          <Button type="button" onClick={onClose}>
            {ready ? "Cancel" : "Close"}
          </Button>
          {ready && (
            <Button type="button" variant="primary" icon="locked" loading={busy} disabled={!!dateError || !understood} onClick={submit}>
              {busy ? "Locking" : dateError ? "Lock until the date" : `Lock until ${formatDate(until)}`}
            </Button>
          )}
        </>
      }
    >
      {loadError ? (
        <Banner
          tone="bad"
          title="Couldn’t check the lock"
          action={
            <Button type="button" size="sm" icon="refresh" onClick={load}>
              Try again
            </Button>
          }
        >
          {loadError}
        </Banner>
      ) : !s ? (
        <div className="flex flex-col gap-2" role="status" aria-label="Checking the lock">
          <Skeleton className="h-10 w-full rounded-md" />
          <Skeleton className="h-16 w-full rounded-lg" />
        </div>
      ) : !s.available ? (
        <div className="flex flex-col items-center gap-3 text-center">
          <Mascot pose="confused" size={80} />
          <Banner tone="warn" title="Locking isn’t available here" className="text-left">
            {s.reason}
          </Banner>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <Mascot pose="locked" size={64} />
            <p className="text-body text-muted">
              {s.until ? `Locked until ${formatDay(s.until)}. You can make the lock longer, never shorter.` : "Keep a signed contract, a will or a tax record exactly as it is."}
            </p>
          </div>
          <Field label="Keep it locked until" hint={dateError ? undefined : "Ten years is a common rule for signed contracts."} error={date ? dateError : undefined}>
            <Input type="date" value={date} min={minDate} onChange={(e) => (setDate(e.target.value), setError(""))} />
          </Field>
          {!dateError && (
            <Banner tone="warn" title={`Can’t be deleted or changed until ${formatDay(until)}.`}>
              Nobody can change, move or delete it until then, not even you. Amazon enforces this, so it can’t be undone early.
            </Banner>
          )}
          <Checkbox checked={understood} onCheckedChange={setUnderstood} label="I understand this can’t be undone" />
          {error && (
            <Banner
              tone="bad"
              action={
                <Button type="button" size="sm" icon="refresh" disabled={!understood || !!dateError} onClick={submit}>
                  Try again
                </Button>
              }
            >
              {error}
            </Banner>
          )}
        </div>
      )}
    </Dialog>
  );
}
