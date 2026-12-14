"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatBytes, plural } from "@/client/format";
import { Button, Field, Input, Mascot } from "@/components/ui";

export type DeleteCheck = {
  files: number;
  bytes: number;
  needsConfirm: boolean;
  phrase: string;
  limitFiles: number;
  limitGb: number;
  folders?: number;
  permanent?: boolean;
  why?: "limit" | "folder" | null;
};

const normalise = (v: string) => v.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ").replace(/,/g, "");

export const phraseMatches = (typed: string, phrase: string) => normalise(typed) === normalise(phrase);

// Why a delete asks for typing, in the words shown above the box.
export function guardWords(check: DeleteCheck): { title: string; reason: string } {
  const size = `${plural(check.files, "file")}, ${formatBytes(check.bytes)}`;
  if (check.why !== "folder") {
    const over = check.files > check.limitFiles ? plural(check.limitFiles, "file") : `${check.limitGb.toLocaleString("en-GB")} GB`;
    return { title: `That’s more than usual: ${size}.`, reason: `Deleting more than ${over} at once needs a typed confirmation. The limit is in Settings › Protection.` };
  }
  const what = check.folders === 1 ? "the folder’s name" : "the phrase below";
  if (check.permanent) return { title: `This deletes ${size} for good.`, reason: `Nothing inside can be brought back. Type ${what} to go ahead.` };
  return { title: `That’s a whole folder: ${size}.`, reason: `A folder this full needs a typed confirmation. Type ${what} to go ahead.` };
}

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
    ready: !loading && (!needs || phraseMatches(typed, check!.phrase)),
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
  const words = guardWords(check);
  const mismatch = typed.trim() !== "" && !phraseMatches(typed, check.phrase);
  return (
    <div className="flex gap-4 rounded-md bg-sunken p-4 motion-safe:animate-rise-in max-sm:flex-col">
      <Mascot pose="guarding" size={64} className="shrink-0 max-sm:hidden" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-ink tnum">{words.title}</p>
        <p className="mt-0.5 text-small text-muted">{words.reason}</p>
        <Field
          className="mt-3"
          label={
            <>
              Type <span className="font-mono break-all">{check.phrase}</span> to confirm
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
