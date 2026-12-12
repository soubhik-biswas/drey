"use client";

import { useState } from "react";
import { ApiError, api, errorText } from "@/client/api";
import { Banner, Button, InlinePanel, Progress } from "@/components/ui";
import { photoCount, type Place } from "./place";

type Skipped = { videos: number; format: number; tooBig: number; archived: number; locked: number; failed: number };
type Cursor = { bucket: number; key: string };
type StripResult = { changed: number; remaining: number; skipped: Skipped; needsVersions: { id: number; name: string; count: number }[]; next: Cursor | null };
type VersionsOff = { id: number; name: string; count: number }[];

const n = (v: number) => v.toLocaleString("en-GB");

function skippedText(s: Skipped, versions: VersionsOff): string[] {
  const out: string[] = [];
  if (s.videos) out.push(`${n(s.videos)} ${s.videos === 1 ? "video" : "videos"} (Drey can only rewrite photos)`);
  if (s.format) out.push(`${n(s.format)} in a format Drey can't save, like HEIC or RAW`);
  if (s.tooBig) out.push(`${n(s.tooBig)} over 60 MB`);
  if (s.archived) out.push(`${n(s.archived)} resting in Archive`);
  if (s.locked) out.push(`${n(s.locked)} locked`);
  if (s.failed) out.push(`${n(s.failed)} that couldn't be read or saved`);
  for (const v of versions) out.push(`${n(v.count)} in ${v.name}, where versions are off`);
  return out;
}

export function RemoveLocation({ place, onClose, onDone }: { place: Place; onClose: () => void; onDone: (changed: number) => void }) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [error, setError] = useState("");
  const [versionsOff, setVersionsOff] = useState<VersionsOff | null>(null);
  const [result, setResult] = useState<{ changed: number; skipped: Skipped; versions: VersionsOff } | null>(null);

  async function run() {
    setBusy(true);
    setError("");
    setVersionsOff(null);
    let changed = 0;
    let failed = 0;
    let after: Cursor | null = null;
    try {
      for (;;) {
        const last: StripResult = await api<StripResult>(`/places/${place.id}/remove-location`, { body: { after } });
        changed += last.changed;
        failed += last.skipped.failed;
        setDone(changed);
        after = last.next;
        if (!after) {
          setResult({ changed, skipped: { ...last.skipped, failed }, versions: last.needsVersions });
          break;
        }
      }
      if (changed) onDone(changed);
    } catch (err) {
      if (err instanceof ApiError && err.code === "versions_off") setVersionsOff((err.data?.storage as VersionsOff) ?? []);
      setError(errorText(err));
      if (changed) onDone(changed);
    } finally {
      setBusy(false);
    }
  }

  async function turnOnVersions() {
    if (!versionsOff) return;
    setBusy(true);
    try {
      for (const s of versionsOff) await api(`/buckets/${s.id}/versioning`, { body: {} });
    } catch (err) {
      setBusy(false);
      setError(`Couldn't turn on “Keep deleted files”. ${errorText(err)}`);
      return;
    }
    await run();
  }

  if (result) {
    const skipped = skippedText(result.skipped, result.versions);
    return (
      <InlinePanel
        tone={result.changed ? "ok" : "warn"}
        icon={result.changed ? "ok" : "warning"}
        title={result.changed ? `Removed the location from ${photoCount(result.changed)}` : "No photos were changed"}
        description={result.changed ? "Each one was saved again without it. The originals, with their location, stay as earlier versions until you delete them." : undefined}
        onClose={onClose}
        className="mt-5 max-w-[640px]"
        footer={<Button onClick={onClose}>Done</Button>}
      >
        {skipped.length > 0 && (
          <div className="text-small text-muted">
            <p className="font-semibold text-ink">Left as they are:</p>
            <ul className="mt-1 list-disc pl-5">
              {skipped.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </div>
        )}
      </InlinePanel>
    );
  }

  return (
    <InlinePanel
      tone="warn"
      icon="pin-map"
      title={`Remove the location from ${photoCount(place.count)}?`}
      description="Drey saves each photo again without the place it was taken, keeping its date and camera. The original stays as an earlier version, so you can go back. The photos leave this place."
      onClose={busy ? undefined : onClose}
      className="mt-5 max-w-[640px]"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="danger" icon="pin-map" loading={busy} onClick={() => void run()}>
            {busy ? (done ? `Removed from ${n(done)}` : "Removing") : error && !versionsOff ? "Try again" : "Remove location"}
          </Button>
        </>
      }
    >
      {busy && place.count > 1 && <Progress value={Math.min(100, (done / place.count) * 100)} label="Removing locations" />}
      {versionsOff && (
        <Banner
          tone="warn"
          title="“Keep deleted files” is off"
          action={
            <Button size="sm" icon="versions" loading={busy} onClick={() => void turnOnVersions()}>
              Turn on and continue
            </Button>
          }
        >
          {error}
        </Banner>
      )}
      {error && !versionsOff && <Banner tone="bad">{error}</Banner>}
    </InlinePanel>
  );
}
