"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { Banner, Button, Mascot, toast } from "@/components/ui";
import { placeLabel, readyWords, type ComingBack, type FolderStatus } from "./words";
import { FrostLines } from "./FrostLines";

const POLL_MS = 60_000;

export function useFolderStorage(bucketId: number, prefix: string, version: unknown) {
  const [status, setStatus] = useState<FolderStatus | null>(null);
  const load = useCallback(
    () =>
      api<FolderStatus>(`/storage/folder?bucket=${bucketId}&prefix=${encodeURIComponent(prefix)}`).then(
        (r) => setStatus(r),
        () => undefined,
      ),
    [bucketId, prefix],
  );

  useEffect(() => {
    setStatus(null);
  }, [bucketId, prefix]);

  useEffect(() => {
    void load();
  }, [load, version]);

  const waiting = !!status?.restores.some((r) => r.state === "restoring");
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, POLL_MS);
    return () => clearInterval(t);
  }, [waiting, load]);

  return { status, reload: load };
}

function Row({ r, bucketId, canNotify, onChanged, openHref }: { r: ComingBack; bucketId: number; canNotify: boolean; onChanged: () => void; openHref: string }) {
  const [busy, setBusy] = useState(false);
  const place = placeLabel(r.place);
  async function notify() {
    setBusy(true);
    try {
      await api("/storage/notify", { body: { bucket: bucketId, key: r.key } });
      toast.ok("We’ll email you when it’s ready");
      onChanged();
    } catch (err) {
      toast.error("Couldn’t set the reminder", { description: errorText(err), action: { label: "Try again", onClick: () => void notify() } });
    } finally {
      setBusy(false);
    }
  }

  if (r.state === "restored") {
    return (
      <Banner
        tone="ok"
        title={`${r.name} is back.`}
        action={
          <Button size="sm" href={openHref}>
            Open
          </Button>
        }
      >
        <span className="flex items-center gap-2">
          {r.place === "freeze" && <FrostLines state="melting" size={22} className="shrink-0" />}
          <span>{r.expiresAt ? `You can open it until ${readyWords(r.expiresAt)}, then it goes back to ${place}.` : `You can open it now. It goes back to ${place} in a few days.`}</span>
        </span>
      </Banner>
    );
  }
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[12px] bg-freeze-tint px-4 py-3 text-body text-ink motion-safe:animate-rise-in">
      <Mascot pose="frozen" size={56} />
      <p className="min-w-0 flex-1 basis-56">
        <b className="font-semibold">Coming back: {r.name}.</b> Ready by {readyWords(r.readyBy)}. It stays out for {r.days} {r.days === 1 ? "day" : "days"}, then goes back to {place}.
      </p>
      {r.notify ? (
        <span className="text-small text-muted max-sm:basis-full">We’ll email you when it’s ready.</span>
      ) : (
        canNotify && (
          <Button type="button" size="sm" icon="bell" loading={busy} onClick={notify} className="max-sm:w-full">
            Notify me
          </Button>
        )
      )}
    </div>
  );
}

export function ComingBackBanners({
  bucketId,
  status,
  onChanged,
  fileHref,
}: {
  bucketId: number;
  status: FolderStatus | null;
  onChanged: () => void;
  fileHref: (key: string) => string;
}) {
  if (!status?.restores.length) return null;
  const shown = status.restores.slice(0, 3);
  const more = status.restores.length - shown.length;
  return (
    <>
      {shown.map((r) => (
        <Row key={r.key} r={r} bucketId={bucketId} canNotify={status.canNotify} onChanged={onChanged} openHref={fileHref(r.key)} />
      ))}
      {more > 0 && <p className="text-small text-muted">{more === 1 ? "1 more file is" : `${more} more files are`} on the way back. Each one shows its time in the list.</p>}
    </>
  );
}
