"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatBytes } from "@/client/format";
import { Banner, Button, Dialog } from "@/components/ui";
import { MassDeleteGuard, type DeleteCheck } from "@/components/cost/MassDeleteGuard";
import { confirmPhrase, deleteBatches, needsTypedConfirm, normalisePhrase, type PlannedFile } from "./delete-plan";

type Protection = { protection: { deleteFiles: number; deleteGb: number } };

const n = (v: number) => v.toLocaleString("en-GB");
const plural = (v: number, one: string, many: string) => `${n(v)} ${v === 1 ? one : many}`;

export function CleanupDeleteDialog({
  open,
  onOpenChange,
  files,
  recoverable,
  onDeleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  files: PlannedFile[];
  recoverable: Record<number, boolean> | undefined;
  onDeleted: (gone: Set<string>, done: number, failure: string | null) => void;
}) {
  const [limits, setLimits] = useState<{ limitFiles: number; limitGb: number } | null>(null);
  const [checkError, setCheckError] = useState("");
  const [checking, setChecking] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const retry = useCallback(() => setAttempt((a) => a + 1), []);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setChecking(true);
    setCheckError("");
    api<Protection>("/protection")
      .then(
        (r) => live && setLimits({ limitFiles: r.protection.deleteFiles, limitGb: r.protection.deleteGb }),
        (e) => live && setCheckError(errorText(e)),
      )
      .finally(() => live && setChecking(false));
    return () => {
      live = false;
    };
  }, [open, attempt]);

  useEffect(() => {
    if (!open) {
      setTyped("");
      setError("");
      setProgress(0);
    }
  }, [open]);

  const bytes = files.reduce((s, f) => s + f.size, 0);
  const permanent = files.filter((f) => !recoverable?.[f.bucketId]).length;
  const needs = !!limits && needsTypedConfirm(files, limits);
  const phrase = confirmPhrase(files.length);
  const check: DeleteCheck | null = limits ? { files: files.length, bytes, needsConfirm: needs, phrase, limitFiles: limits.limitFiles, limitGb: limits.limitGb } : null;
  const ready = !!limits && !checking && (!needs || normalisePhrase(typed) === phrase);
  const guard = { check, error: checkError, loading: checking, typed, setTyped, retry, needsConfirm: needs, ready, confirm: needs ? typed : undefined };

  async function run() {
    setBusy(true);
    setError("");
    setProgress(0);
    const gone = new Set<string>();
    let done = 0;
    try {
      for (const batch of deleteBatches(files, { confirmed: needs })) {
        await api("/files/delete", { body: batch });
        done += batch.keys.length;
        setProgress(done);
        for (const k of batch.keys) gone.add(`${batch.bucket}:${k}`);
      }
      onDeleted(gone, done, null);
      onOpenChange(false);
    } catch (err) {
      const message = done ? `Deleted ${plural(done, "file", "files")}, then stopped: ${errorText(err)}` : errorText(err);
      setError(message);
      if (done) onDeleted(gone, done, message);
    } finally {
      setBusy(false);
    }
  }

  const label = `Delete ${plural(files.length, "file", "files")}`;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !busy && onOpenChange(o)}
      title={`${label}?`}
      description={
        permanent === 0
          ? `They go to Recently deleted, where you can bring them back. The ${formatBytes(bytes)} is freed once they're cleared from there.`
          : permanent === files.length
            ? `This frees ${formatBytes(bytes)}. Your storage doesn't keep deleted files, so this can't be undone.`
            : `${plural(permanent, "file is", "files are")} in storage that doesn't keep deleted files and can't be brought back. The rest go to Recently deleted.`
      }
      footer={
        <>
          <Button type="button" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="danger" icon="trash" loading={busy || checking} disabled={!ready} onClick={() => void run()}>
            {busy ? `Deleting ${n(progress)} of ${n(files.length)}` : error ? "Try again" : label}
          </Button>
        </>
      }
    >
      {needs || checkError || error ? (
        <div className="flex flex-col gap-3">
          <MassDeleteGuard guard={guard} />
          {error && <Banner tone="bad">{error}</Banner>}
        </div>
      ) : undefined}
    </Dialog>
  );
}
