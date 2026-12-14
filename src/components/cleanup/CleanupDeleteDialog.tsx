"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatBytes, plural } from "@/client/format";
import { Banner, Button, Dialog, Field, Input } from "@/components/ui";
import { MassDeleteGuard, type DeleteCheck } from "@/components/cost/MassDeleteGuard";
import { deleteBatches, deleteGate, permanentCount, type PlannedFile, type Recoverable } from "./delete-plan";

type Protection = { protection: { deleteFiles: number; deleteGb: number } };

const n = (v: number) => v.toLocaleString("en-GB");

function CountGuard({ count, permanent, typed, setTyped }: { count: number; permanent: number; typed: string; setTyped: (v: string) => void }) {
  const shown = n(count);
  const mismatch = typed.trim() !== "" && typed.replace(/[\s,]/g, "") !== String(count);
  return (
    <div className="rounded-md bg-sunken p-4 motion-safe:animate-rise-in">
      <p className="font-semibold text-ink tnum">{permanent === count ? (count === 1 ? "This file will be gone for good" : "These files will be gone for good") : `${plural(permanent, "file", "files")} will be gone for good`}</p>
      <p className="mt-0.5 text-small text-muted">“Keep deleted files” is off where {permanent === 1 ? "it is" : "they are"} stored, so there is no copy to bring back. You can turn it on in Settings › Storage first.</p>
      <Field
        className="mt-3"
        label={
          <>
            Type <span className="font-mono">{shown}</span>, the number of files, to confirm
          </>
        }
        error={mismatch ? `It needs to read ${shown}.` : undefined}
        fix={
          mismatch ? (
            <Button size="sm" variant="ghost" type="button" onClick={() => setTyped("")}>
              Clear
            </Button>
          ) : undefined
        }
      >
        <Input autoComplete="off" spellCheck={false} inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={shown} />
      </Field>
    </div>
  );
}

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
  recoverable: Recoverable;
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
  const permanent = permanentCount(files, recoverable);
  const gate = deleteGate(files, recoverable, limits, typed);
  const needs = gate.kind === "phrase";
  const check: DeleteCheck | null = limits ? { files: files.length, bytes, needsConfirm: needs, phrase: gate.phrase, limitFiles: limits.limitFiles, limitGb: limits.limitGb } : null;
  const ready = !checking && gate.ready;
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
      // The list is shorter now, so the number typed before no longer stands.
      if (done) setTyped("");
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
            ? `This frees ${formatBytes(bytes)}. It can't be undone: nothing deleted here can be brought back.`
            : `${plural(permanent, "file", "files")} can't be brought back once deleted. The rest go to Recently deleted.`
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
      {gate.kind === "count" || needs || checkError || error ? (
        <div className="flex flex-col gap-3">
          {gate.kind === "count" && !checkError && <CountGuard count={files.length} permanent={permanent} typed={typed} setTyped={setTyped} />}
          <MassDeleteGuard guard={guard} />
          {error && <Banner tone="bad">{error}</Banner>}
        </div>
      ) : undefined}
    </Dialog>
  );
}
