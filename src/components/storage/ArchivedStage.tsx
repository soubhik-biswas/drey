"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { Banner, Button, Mascot, StatusMark, toast } from "@/components/ui";
import { BringBackDialog } from "./BringBackDialog";
import { AskBringBack } from "./AskOwner";
import { readyWords, type RestoreStatus } from "./words";

const POLL_MS = 60_000;

export function ArchivedStage({
  bucketId,
  fileKey,
  place,
  restoring,
  canModify,
  canAsk = false,
  where,
  onBack,
}: {
  bucketId: number;
  fileKey: string;
  place: "archive" | "freeze";
  restoring: boolean;
  canModify: boolean;
  canAsk?: boolean;
  where: string;
  onBack: () => void;
}) {
  const [s, setS] = useState<RestoreStatus | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const name = place === "freeze" ? "Deep freeze" : "Archive";
  const backRef = useRef(onBack);
  backRef.current = onBack;

  const check = useCallback(
    () =>
      api<RestoreStatus>(`/storage/restore?bucket=${bucketId}&key=${encodeURIComponent(fileKey)}`).then(
        (r) => {
          setS(r);
          setError("");
          if (r.state === "restored" || r.state === "none") backRef.current();
        },
        (err) => setError(errorText(err)),
      ),
    [bucketId, fileKey],
  );

  useEffect(() => {
    if (!restoring) return;
    void check();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void check();
    }, POLL_MS);
    return () => clearInterval(t);
  }, [restoring, check]);

  async function notify() {
    setBusy(true);
    try {
      await api("/storage/notify", { body: { bucket: bucketId, key: fileKey } });
      toast.ok("We’ll email you when it’s ready");
      await check();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[520px] flex-col items-center justify-center px-4 py-10 text-center">
      <Mascot pose={restoring ? "thinking" : "frozen"} size={96} />
      <StatusMark state={place} className="mt-4" />
      <h2 className="mt-3 text-h2 text-ink">{restoring ? `Coming back from ${name}` : `This file is resting in ${name}`}</h2>
      <p className="mt-2 text-body-lg text-muted">
        {restoring
          ? s?.readyBy
            ? `Ready by ${readyWords(s.readyBy)}. It stays out for ${s.days ?? 7} days, then goes back to ${name}.`
            : "Your storage is making a copy you can open. This page checks again every minute."
          : `Bring a copy back to open or download it. ${place === "freeze" ? "That takes 12 to 48 hours" : "That takes from a few minutes to 12 hours"} and costs a little extra with your storage provider.`}
      </p>
      {restoring && s?.canNotify && !s.notify && (
        <Button type="button" icon="bell" loading={busy} onClick={notify} className="mt-5 max-md:w-full">
          Notify me
        </Button>
      )}
      {restoring && s?.notify && <p className="mt-4 text-body text-ink">We’ll email you when it’s ready.</p>}
      {!restoring && canModify && (
        <Button type="button" variant="primary" icon="restore" onClick={() => setOpen(true)} className="mt-5 max-md:w-full">
          Bring back
        </Button>
      )}
      {!restoring && !canModify && (canAsk ? <AskBringBack bucketId={bucketId} fileKey={fileKey} /> : <p className="mt-4 text-body text-ink">Ask the owner to bring it back.</p>)}
      {error && (
        <Banner
          tone="bad"
          className="mt-4 w-full text-left"
          action={
            <Button type="button" size="sm" icon="refresh" onClick={() => void check()}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}
      {open && <BringBackDialog bucketId={bucketId} fileKey={fileKey} where={where} onClose={() => setOpen(false)} onDone={onBack} />}
    </div>
  );
}
