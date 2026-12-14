"use client";

import { useEffect, useRef } from "react";
import { Button, Dialog, Icon, LoadingRegion, Skeleton } from "@/components/ui";
import { MassDeleteGuard, useDeleteCheck } from "@/components/cost/MassDeleteGuard";
import { deleteAftermath, deleteSummary, deleteTitle } from "./delete-words";

// Matches the most items the server will undo in one go.
const UNDO_LIMIT = 1000;

export function DeleteDialog({
  open,
  keys,
  bucketId,
  versioning,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  keys: string[];
  bucketId: number;
  versioning: string | null;
  busy: boolean;
  error: string;
  onConfirm: (confirm?: string) => void;
  onCancel: () => void;
}) {
  const guard = useDeleteCheck(open ? bucketId : undefined, keys);
  const { retry } = guard;
  const cancel = useRef<HTMLButtonElement>(null);
  // The server re-measures on delete; refresh the phrase if the counts moved since the dialog opened.
  useEffect(() => {
    if (error) retry();
  }, [error, retry]);
  // The selection is cleared as the dialog leaves; keep its words until it has gone.
  const last = useRef(keys);
  if (keys.length) last.current = keys;
  const shown = last.current;
  const hasFolder = keys.some((k) => k.endsWith("/"));
  const counting = hasFolder && !guard.check && !guard.error;
  const summary = guard.needsConfirm ? null : deleteSummary(shown, guard.check);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && !busy && onCancel()}
      title={shown.length ? deleteTitle(shown) : "Delete?"}
      description={deleteAftermath(shown, versioning === "Enabled", UNDO_LIMIT)}
      initialFocus={cancel}
      footer={
        <>
          <Button ref={cancel} type="button" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
          <Button type="button" variant="danger" icon="trash" loading={busy || guard.loading} disabled={!guard.ready || counting || (hasFolder && !!guard.error)} onClick={() => onConfirm(guard.confirm)}>
            {busy ? "Deleting" : "Delete"}
          </Button>
        </>
      }
    >
      {counting || summary || guard.needsConfirm || guard.error || error ? (
        <div className="flex flex-col gap-3">
          {counting && (
            <LoadingRegion label="Counting what’s inside" className="flex h-[22px] items-center">
              <Skeleton className="h-3.5 w-56 max-w-full" />
            </LoadingRegion>
          )}
          {summary && <p className="text-body font-semibold text-ink tnum">{summary}</p>}
          <MassDeleteGuard guard={guard} />
          {error && (
            <p role="alert" className="flex items-center gap-2 text-small text-bad">
              <Icon name="error" size={16} />
              {error}
            </p>
          )}
        </div>
      ) : undefined}
    </Dialog>
  );
}
