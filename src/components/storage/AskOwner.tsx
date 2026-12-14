"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatWhen } from "@/client/format";
import { Badge, Banner, Button, Field, InlinePanel, LoadingRegion, RadioGroup, Skeleton, Textarea, toast } from "@/components/ui";
import type { MoveRequest } from "./PendingMoves";

const plural = (n: number, word: string) => `${n.toLocaleString("en-GB")} ${word}${n === 1 ? "" : "s"}`;

function useOpenRequest(bucketId: number, key: string, kind: MoveRequest["kind"]) {
  const [request, setRequest] = useState<MoveRequest | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    setLoaded(false);
    setError("");
    api<{ items: MoveRequest[] }>(`/move-requests?bucket=${bucketId}&key=${encodeURIComponent(key)}&open=1`).then(
      (r) => {
        setRequest(r.items.find((i) => i.kind === kind) ?? null);
        setLoaded(true);
      },
      (err) => {
        setError(errorText(err));
        setLoaded(true);
      },
    );
  }, [bucketId, key, kind]);
  useEffect(load, [load]);
  return { request, setRequest, loaded, error, load };
}

export function AskBringBack({ bucketId, fileKey }: { bucketId: number; fileKey: string }) {
  const { request, setRequest, loaded, error: loadError, load } = useOpenRequest(bucketId, fileKey, "bring_back");
  const [busy, setBusy] = useState<"ask" | "cancel" | null>(null);
  const [failed, setFailed] = useState<{ what: "ask" | "cancel"; message: string } | null>(null);
  const setError = (message: string, what: "ask" | "cancel" = "ask") => setFailed(message ? { what, message } : null);
  const error = failed?.message ?? loadError;
  const retry = () => (failed?.what === "ask" ? void ask() : failed?.what === "cancel" ? void cancel() : load());

  async function ask() {
    setBusy("ask");
    setError("");
    try {
      const r = await api<{ item: MoveRequest }>("/move-requests", { body: { bucket: bucketId, key: fileKey, kind: "bring_back" } });
      setRequest(r.item);
      toast.ok("Asked the owner", { description: "You’ll get a notification when they decide." });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  async function cancel() {
    if (!request) return;
    setBusy("cancel");
    setError("");
    try {
      await api(`/move-requests/${request.id}/cancel`, { body: {} });
      setRequest(null);
      toast("Request cancelled");
    } catch (err) {
      setError(errorText(err), "cancel");
    } finally {
      setBusy(null);
    }
  }

  if (!loaded)
    return (
      <LoadingRegion label="Checking whether you’ve asked already" className="mt-5 flex w-full flex-col items-center gap-3">
        <Skeleton className="my-1 h-3.5 w-72 max-w-full" />
        <Skeleton className="h-10 w-64 max-w-full rounded-md" />
      </LoadingRegion>
    );
  return (
    <div className="mt-5 flex w-full flex-col items-center gap-3">
      {request ? (
        <>
          <Badge tone="warn" icon="hourglass">
            Waiting for the owner’s OK
          </Badge>
          <p className="text-body text-ink">You asked {formatWhen(request.createdAt, { style: "sentence" })}. You’ll get a notification when they decide.</p>
          <Button type="button" variant="ghost" loading={busy === "cancel"} onClick={() => void cancel()}>
            Cancel the request
          </Button>
        </>
      ) : (
        <>
          <p className="text-body text-ink">Only the owner can bring files back, because it costs them a little with their storage provider.</p>
          <Button type="button" variant="primary" icon="hand" loading={busy === "ask"} onClick={() => void ask()} className="max-md:w-full">
            Ask the owner to bring it back
          </Button>
        </>
      )}
      {error && (
        <Banner
          tone="bad"
          className="w-full text-left"
          action={
            <Button type="button" size="sm" icon="refresh" onClick={retry}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}
    </div>
  );
}

type AskPlace = "archive" | "freeze";

export function AskMovePanel({
  bucketId,
  itemKey,
  name,
  onClose,
  onDone,
  onCancelled,
}: {
  bucketId: number;
  itemKey: string;
  name: string;
  onClose: () => void;
  onDone: (notice: string) => void;
  onCancelled?: () => void;
}) {
  const { request, setRequest, loaded, error: loadError, load } = useOpenRequest(bucketId, itemKey, "change");
  const [place, setPlace] = useState<AskPlace>("archive");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const tooLong = Array.from(note.trim()).length > 300;

  async function cancel() {
    if (!request) return;
    setCancelling(true);
    setCancelError("");
    try {
      await api(`/move-requests/${request.id}/cancel`, { body: {} });
      setRequest(null);
      toast("Request cancelled", { description: "Nothing moves." });
      onCancelled?.();
    } catch (err) {
      setCancelError(errorText(err));
    } finally {
      setCancelling(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (tooLong) return;
    setBusy(true);
    setError("");
    try {
      const r = await api<{ item: MoveRequest }>("/move-requests", { body: { bucket: bucketId, key: itemKey, kind: "change", place, note: note.trim() || undefined } });
      onDone(`Asked the owner to move ${r.item.folder ? `${plural(r.item.files, "file")} in ${name}` : name} to ${place === "freeze" ? "Deep freeze" : "Archive"}. Waiting for their OK; you’ll get a notification when they decide.`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <InlinePanel title={`Ask to store ${name} for less`} description="Moving files costs the owner, so they say yes or no first. Nothing moves until then." icon="archive" onClose={onClose}>
      {!loaded ? (
        <LoadingRegion label="Checking whether you’ve asked already" className="flex max-w-[520px] flex-col gap-4">
          <Skeleton className="h-[68px] w-full rounded-lg" />
          <Skeleton className="h-[68px] w-full rounded-lg" />
          <Skeleton className="h-16 w-full rounded-md" />
        </LoadingRegion>
      ) : request ? (
        <div className="flex max-w-[520px] flex-col items-start gap-3">
          <Badge tone="warn" icon="hourglass">
            Waiting for the owner’s OK
          </Badge>
          <p className="text-body text-ink">
            You asked to move it to {request.place === "freeze" ? "Deep freeze" : "Archive"} {formatWhen(request.createdAt, { style: "sentence" })}. You’ll get a notification when
            they decide.
          </p>
          {cancelError && (
            <Banner
              tone="bad"
              className="w-full"
              action={
                <Button type="button" size="sm" icon="refresh" onClick={() => void cancel()}>
                  Try again
                </Button>
              }
            >
              Couldn’t cancel the request. {cancelError}
            </Banner>
          )}
          <div className="flex w-full justify-end gap-2 max-sm:flex-col max-sm:items-stretch">
            <Button type="button" variant="ghost" onClick={onClose}>
              Close
            </Button>
            <Button type="button" icon="close" loading={cancelling} onClick={() => void cancel()}>
              Cancel the request
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="flex max-w-[520px] flex-col gap-4" noValidate>
          <RadioGroup<AskPlace>
            label="Where to keep it"
            variant="cards"
            value={place}
            onValueChange={setPlace}
            options={[
              { value: "archive", label: "Archive", description: "Cheaper. Opening a file means bringing it back first, from minutes to 12 hours." },
              { value: "freeze", label: "Deep freeze", description: "Cheapest. Bringing a file back takes 12 to 48 hours." },
            ]}
          />
          <Field label="Note to the owner" optional error={tooLong ? "Keep the note under 300 characters." : undefined} fix={tooLong ? <Button type="button" size="sm" variant="ghost" onClick={() => setNote(Array.from(note.trim()).slice(0, 300).join(""))}>Shorten it</Button> : undefined}>
            <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why it can be put away" />
          </Field>
          {error && <Banner tone="bad">{error}</Banner>}
          <div className="flex justify-end gap-2 max-sm:flex-col max-sm:items-stretch">
            <Button type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" icon="send" loading={busy}>
              {busy ? "Asking" : "Ask the owner"}
            </Button>
          </div>
        </form>
      )}
      {loaded && loadError && (
        <Banner
          tone="bad"
          className="mt-3"
          action={
            <Button type="button" size="sm" icon="refresh" onClick={load}>
              Try again
            </Button>
          }
        >
          Couldn’t check for an earlier request. {loadError}
        </Banner>
      )}
    </InlinePanel>
  );
}
