"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatBytes } from "@/client/format";
import { Button, Field, Input, Mascot } from "@/components/ui";

export type DeleteCheck = { files: number; bytes: number; needsConfirm: boolean; phrase: string; limitFiles: number; limitGb: number };

const normalise = (v: string) => v.trim().toLowerCase().replace(/\s+/g, " ").replace(/,/g, "");

export function useDeleteCheck(bucketId: number | undefined, keys: string[]) {
  const [check, setCheck] = useState<DeleteCheck | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [typed, setTyped] = useState("");
  const [attempt, setAttempt] = useState(0);
  const sig = keys.join("\n");
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    if (!bucketId || !keys.length) {
      setCheck(null);
      setTyped("");
      return;
    }
    let live = true;
    setLoading(true);
    setError("");
    api<DeleteCheck>("/files/delete-check", { body: { bucket: bucketId, keys } })
      .then(
        (c) => live && setCheck(c),
        (e) => live && setError(errorText(e)),
      )
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bucketId, sig, attempt]);

  const needs = !!check?.needsConfirm;
  return {
    check,
    error,
    loading,
    typed,
    setTyped,
    retry,
    needsConfirm: needs,
    ready: !loading && (!needs || normalise(typed) === check!.phrase),
    confirm: needs ? typed : undefined,
  };
}

export function MassDeleteGuard({ guard }: { guard: ReturnType<typeof useDeleteCheck> }) {
  const { check, error, typed, setTyped, needsConfirm, retry } = guard;
  if (error)
    return (
      <p role="alert" className="flex flex-wrap items-center gap-2 text-small text-bad">
        Couldn&apos;t check how much this deletes. {error}
        <Button size="sm" variant="ghost" type="button" icon="refresh" onClick={retry}>
          Check again
        </Button>
      </p>
    );
  if (!check || !needsConfirm) return null;
  const overFiles = check.files > check.limitFiles;
  const mismatch = typed.trim() !== "" && normalise(typed) !== check.phrase;
  return (
    <div className="flex gap-4 rounded-md bg-sunken p-4 motion-safe:animate-rise-in max-sm:flex-col">
      <Mascot pose="guarding" size={64} className="shrink-0 max-sm:hidden" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-ink tnum">
          That&apos;s more than usual: {check.files.toLocaleString("en-GB")} {check.files === 1 ? "file" : "files"}, {formatBytes(check.bytes)}.
        </p>
        <p className="mt-0.5 text-small text-muted">
          Deleting more than {overFiles ? `${check.limitFiles.toLocaleString("en-GB")} files` : `${check.limitGb.toLocaleString("en-GB")} GB`} at once needs a typed confirmation. The limit is in
          Settings › Protection.
        </p>
        <Field
          className="mt-3"
          label={
            <>
              Type <span className="font-mono">{check.phrase}</span> to confirm
            </>
          }
          error={mismatch ? `It needs to read “${check.phrase}”.` : undefined}
          fix={
            mismatch ? (
              <Button size="sm" variant="ghost" type="button" onClick={() => setTyped("")}>
                Clear
              </Button>
            ) : undefined
          }
        >
          <Input autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={check.phrase} />
        </Field>
      </div>
    </div>
  );
}
