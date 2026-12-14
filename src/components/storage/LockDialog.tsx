"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatBytes, formatDate, formatDay, fromDateInput, toDateInput } from "@/client/format";
import { Banner, Button, Checkbox, Dialog, Field, Input, LoadingRegion, Mascot, Skeleton } from "@/components/ui";
import { Padlock } from "./Padlock";

type LockStatus = {
  available: boolean;
  until: number | null;
  mode: string | null;
  reason: string | null;
  folder?: true;
  files?: number;
  bytes?: number;
  locked?: number;
  lockedUntil?: number | null;
  tooMany?: boolean;
  maxFiles?: number;
};
type LockResult = { until: number; locked?: number; longer?: number; files?: number; bytes?: number };

const DAY = 86400_000;
const plural = (n: number, word: string) => `${n.toLocaleString("en-GB")} ${word}${n === 1 ? "" : "s"}`;

export function LockDialog({ bucketId, fileKey, name, onClose, onDone }: { bucketId: number; fileKey: string; name: string; onClose: () => void; onDone: () => void }) {
  const folder = fileKey.endsWith("/");
  const [s, setS] = useState<LockStatus | null>(null);
  const [loadError, setLoadError] = useState("");
  const [date, setDate] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<LockResult | null>(null);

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
      const r = await api<LockResult>("/storage/lock", { body: { bucket: bucketId, key: fileKey, until } });
      setDone(r);
      onDone();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const empty = folder && s?.files === 0;
  const ready = !!s?.available && !done && !empty && !s.tooMany;
  const what = folder && s ? `${plural(s.files ?? 0, "file")} in ${name}` : name;

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={done ? "Locked" : folder ? "Lock the whole folder" : "Lock until a date"}
      description={done ? undefined : folder ? `${name}${s?.bytes !== undefined ? ` · ${formatBytes(s.bytes)}` : ""}` : name}
      footer={
        <>
          <Button type="button" variant={done ? "primary" : "default"} onClick={onClose}>
            {done ? "Done" : ready ? "Cancel" : "Close"}
          </Button>
          {ready && (
            <Button type="button" variant="primary" icon="locked" loading={busy} disabled={!!dateError || !understood} onClick={submit}>
              {busy ? "Locking" : dateError ? "Lock until the date" : `Lock until ${formatDate(until)}`}
            </Button>
          )}
        </>
      }
    >
      {done ? (
        <div className="flex flex-col items-center gap-3 text-center" role="status">
          <Padlock size={64} snap />
          <p className="text-body-lg font-semibold text-ink">
            {folder ? `${plural(done.locked ?? 0, "file")} locked until ${formatDay(done.until)}.` : `Locked until ${formatDay(done.until)}.`}
          </p>
          <p className="max-w-[360px] text-small text-muted">
            {folder && done.longer ? `${plural(done.longer, "file")} already had a longer lock and kept it. ` : ""}
            {folder ? "Files added to the folder later aren’t locked." : "Nobody can change, move or delete it until then."}
          </p>
        </div>
      ) : loadError ? (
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
        <LoadingRegion label="Checking the lock" className="flex flex-col gap-2">
          <Skeleton className="h-10 w-full rounded-md" />
          <Skeleton className="h-16 w-full rounded-lg" />
        </LoadingRegion>
      ) : !s.available ? (
        <div className="flex flex-col items-center gap-3 text-center">
          <Mascot pose="confused" size={80} />
          <Banner tone="warn" title="Locking isn’t available here" className="text-left">
            {s.reason}
          </Banner>
        </div>
      ) : empty ? (
        <Banner tone="info" title="Nothing to lock yet">
          This folder has no files. Add the files you want to keep, then lock the folder.
        </Banner>
      ) : s.tooMany ? (
        <Banner tone="warn" title="Too many files for one go">
          This folder has more than {(s.maxFiles ?? 1000).toLocaleString("en-GB")} files. Lock the folders inside it one at a time.
        </Banner>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <Mascot pose="locked" size={64} />
            <p className="text-body text-muted">
              {folder
                ? s.locked
                  ? `${plural(s.locked, "file")} here ${s.locked === 1 ? "is" : "are"} already locked${s.lockedUntil ? `, the longest until ${formatDay(s.lockedUntil)}` : ""}. Longer locks stay as they are.`
                  : "Every file in this folder and the folders inside it gets the same lock."
                : s.until
                  ? `Locked until ${formatDay(s.until)}. You can make the lock longer, never shorter.`
                  : "Keep a signed contract, a will or a tax record exactly as it is."}
            </p>
          </div>
          <Field label="Keep it locked until" hint={dateError ? undefined : "Ten years is a common rule for signed contracts."} error={date ? dateError : undefined}>
            <Input type="date" value={date} min={minDate} onChange={(e) => (setDate(e.target.value), setError(""))} />
          </Field>
          {!dateError && (
            <Banner tone="warn" title={`Can’t be deleted or changed until ${formatDay(until)}.`}>
              Nobody can change, move or delete {folder ? `the ${what}` : "it"} until then, not even you. Your storage enforces this, so it can’t be undone early.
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
