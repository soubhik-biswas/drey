"use client";

import { useEffect, useState } from "react";
import { api, ApiError, errorText } from "@/client/api";
import { formatBytes, formatDay } from "@/client/format";
import { Banner, Button, FileIcon, Sheet, Skeleton, StatusMark, toast } from "@/components/ui";
import { ChoiceCards } from "./ChoiceCards";
import { PLACE_NAME, perMonth, type Place, type Speed } from "./words";

type Summary = {
  key: string;
  name: string;
  folder: boolean;
  files: number;
  bytes: number;
  lastModified: number | null;
  current: Place | "other" | null;
  by: Record<Place | "other", { files: number; bytes: number }>;
  monthly: Record<Place, number>;
  minDays: { archive: number; freeze: number };
  speeds: { archive: Speed[]; freeze: Speed[] };
  locked: number;
};

type Result = { changed: number; skipped: { already: number; needsBringBack: number; locked: number }; place: Place };

const plural = (n: number, word: string) => `${n.toLocaleString("en-GB")} ${word}${n === 1 ? "" : "s"}`;

export function StorageSheet({
  bucketId,
  itemKey,
  onClose,
  onDone,
  onBringBack,
}: {
  bucketId: number;
  itemKey: string;
  onClose: () => void;
  onDone: () => void;
  onBringBack?: () => void;
}) {
  const [s, setS] = useState<Summary | null>(null);
  const [loadError, setLoadError] = useState("");
  const [choice, setChoice] = useState<Place>("archive");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);

  const load = () => {
    setLoadError("");
    api<Summary>(`/storage/summary?bucket=${bucketId}&key=${encodeURIComponent(itemKey)}`).then(
      (r) => {
        setS(r);
        setChoice(r.current === "archive" || r.current === "freeze" ? (r.current === "archive" ? "freeze" : "ready") : "archive");
      },
      (err) => setLoadError(errorText(err)),
    );
  };

  useEffect(load, [bucketId, itemKey]);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<Result>("/storage/change", { body: { bucket: bucketId, key: itemKey, to: choice } });
      const left = [
        r.skipped.needsBringBack ? `${plural(r.skipped.needsBringBack, "file")} need bringing back first` : "",
        r.skipped.locked ? `${plural(r.skipped.locked, "locked file")} stayed put` : "",
      ].filter(Boolean);
      const where = choice === "ready" ? "ready to open" : `in ${PLACE_NAME[choice]}`;
      toast.ok(r.changed ? `${plural(r.changed, "file")} now ${where}` : `Everything was already ${where}`, left.length ? { description: left.join(". ") + "." } : undefined);
      onDone();
      onClose();
    } catch (err) {
      setError({ message: errorText(err), code: err instanceof ApiError ? err.code : undefined });
    } finally {
      setBusy(false);
    }
  }

  const archivedInside = s ? s.by.archive.files + s.by.freeze.files : 0;
  const unchanged = !!s && !s.folder && s.current === choice;
  const action = choice === "ready" ? "Keep ready" : `Move to ${PLACE_NAME[choice]}`;
  const facts = s
    ? [formatBytes(s.bytes), s.folder ? plural(s.files, "file") : null, s.lastModified ? `last changed ${formatDay(s.lastModified)}` : null].filter(Boolean).join(" · ")
    : undefined;

  const note =
    choice === "ready"
      ? archivedInside
        ? `Files open straight away. ${plural(archivedInside, "file")} in Archive or Deep freeze must be brought back before they can move here.`
        : "Files open straight away. This is the most expensive way to keep them."
      : choice === "archive"
        ? `Files keep their names and folders and stay in search. Opening one means bringing it back first, which takes from a few minutes to 12 hours. Amazon charges for at least ${s?.minDays.archive ?? 90} days in Archive, even if you move it sooner.`
        : `Files keep their names and folders and stay in search. Bringing one back takes 12 to 48 hours. Amazon charges for at least ${s?.minDays.freeze ?? 180} days in Deep freeze, even if you move it sooner.`;

  return (
    <Sheet
      open
      onOpenChange={(o) => !o && onClose()}
      title={s ? `Store ${s.name} for less` : "Store for less"}
      description={facts}
      footer={
        <>
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="primary" loading={busy} disabled={!s || unchanged} onClick={submit}>
            {unchanged ? `Already ${choice === "ready" ? "ready" : `in ${PLACE_NAME[choice]}`}` : busy ? "Moving" : action}
          </Button>
        </>
      }
    >
      {loadError ? (
        <Banner
          tone="bad"
          title="Couldn’t work out the cost"
          action={
            <Button type="button" size="sm" icon="refresh" onClick={load}>
              Try again
            </Button>
          }
        >
          {loadError}
        </Banner>
      ) : !s ? (
        <div className="flex flex-col gap-2" role="status" aria-label="Working out the cost">
          <Skeleton className="h-[72px] w-full rounded-lg" />
          <Skeleton className="h-[72px] w-full rounded-lg" />
          <Skeleton className="h-[72px] w-full rounded-lg" />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <ChoiceCards<Place>
            label="Where to keep it"
            value={choice}
            onChange={(v) => (setChoice(v), setError(null))}
            options={[
              { value: "ready", title: "Keep ready", note: "Opens instantly", aside: perMonth(s.monthly.ready), icon: <FileIcon kind={s.folder ? "folder" : "file"} size="sm" /> },
              { value: "archive", title: "Archive", note: "Brings back in minutes to hours", aside: perMonth(s.monthly.archive), icon: <StatusMark state="archive" label="" /> },
              { value: "freeze", title: "Deep freeze", note: "Takes about 12 hours to bring back", aside: perMonth(s.monthly.freeze), icon: <StatusMark state="freeze" label="" /> },
            ]}
          />
          <p className="text-small text-muted">{note}</p>
          {s.locked > 0 && (
            <p className="text-small text-muted">
              {s.folder ? `${plural(s.locked, "locked file")} will stay where ${s.locked === 1 ? "it is" : "they are"}.` : "This file is locked, so it can’t move until the lock ends."}
            </p>
          )}
          <p className="text-caption text-muted">Costs are estimates from Amazon’s US East prices and may differ a little in your region.</p>
          {error && (
            <Banner
              tone="bad"
              action={
                error.code === "needs_bring_back" && onBringBack ? (
                  <Button type="button" size="sm" icon="restore" onClick={onBringBack}>
                    Bring it back
                  </Button>
                ) : (
                  <Button type="button" size="sm" icon="refresh" onClick={submit}>
                    Try again
                  </Button>
                )
              }
            >
              {error.message}
            </Banner>
          )}
        </div>
      )}
    </Sheet>
  );
}
