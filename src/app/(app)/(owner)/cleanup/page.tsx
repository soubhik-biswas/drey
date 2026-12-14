"use client";

import Link from "next/link";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api, apiUrl, errorText } from "@/client/api";
import { fileHref, formatBytes, formatShortDate, formatWhen, plural } from "@/client/format";
import { Badge, Banner, Button, Card, Checkbox, Chip, EmptyState, FileIcon, Leave, PageHeader, Segmented, Select, StatusDot, StatusMark, cn, fileKind, toast, useFloatFloor, type IconName } from "@/components/ui";
import { CleanupDeleteDialog } from "@/components/cleanup/CleanupDeleteDialog";
import CleanupSkeleton, { CleanupTabSkeleton, type CleanupShape } from "./loading";
import { markedFiles, marksStillListed, permanentCount, suggestedMarks } from "@/components/cleanup/delete-plan";
import { LookAlikeCard, PhotoPickGrid, fileWhen, idOf, type CleanFile, type LookAlikeGroup, type PhotoFile } from "@/components/cleanup/PhotoPicks";

type DupGroup = { id: string; size: number; count: number; wasted: number; files: CleanFile[] };
type DupResp = { groups: DupGroup[]; totalGroups: number; wasted: number; extraCopies: number; scanned?: boolean; recoverable: Record<number, boolean> };
type LargeResp = { min: number; files: CleanFile[]; total: number; bytes: number; recoverable: Record<number, boolean> };
type AlikeResp = { groups: LookAlikeGroup[]; totalGroups: number; extra: number; bytes: number; unread: number; readingOff?: boolean; recoverable: Record<number, boolean> };
type BlurryResp = { files: PhotoFile[]; total: number; bytes: number; unread: number; readingOff?: boolean; recoverable: Record<number, boolean> };
type ShotsResp = { files: PhotoFile[]; total: number; bytes: number; recoverable: Record<number, boolean> };
type VideoFile = PhotoFile & { duration: number | null };
type VideosResp = { min: number; files: VideoFile[]; total: number; bytes: number; recoverable: Record<number, boolean> };
type Tab = "dupes" | "alike" | "blurry" | "screens" | "videos" | "large";

const TABS: Tab[] = ["dupes", "alike", "blurry", "screens", "videos", "large"];
const MB = 1024 ** 2;
const SIZES = [
  { value: 100 * MB, label: "100 MB" },
  { value: 250 * MB, label: "250 MB" },
  { value: 500 * MB, label: "500 MB" },
  { value: 1024 * MB, label: "1 GB" },
  { value: 5120 * MB, label: "5 GB" },
];
const VIDEO_SIZES = [
  { value: 50 * MB, label: "50 MB" },
  { value: 100 * MB, label: "100 MB" },
  { value: 250 * MB, label: "250 MB" },
  { value: 500 * MB, label: "500 MB" },
  { value: 1024 * MB, label: "1 GB" },
  { value: 2048 * MB, label: "2 GB" },
];
const VIDEO_MIN_KEY = "drey.cleanup.videoMin";

function savedVideoMin(): number {
  try {
    const v = Number(localStorage.getItem(VIDEO_MIN_KEY));
    if (VIDEO_SIZES.some((s) => s.value === v)) return v;
  } catch {}
  return 250 * MB;
}

function saveVideoMin(v: number) {
  try {
    localStorage.setItem(VIDEO_MIN_KEY, String(v));
  } catch {}
}

const sizeLabel = (v: number, list = SIZES) => list.find((s) => s.value === v)?.label ?? formatBytes(v);

function videoLength(seconds: number): string {
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

const n = (v: number) => v.toLocaleString("en-GB");
const without = (s: Set<string>, gone: Set<string>) => new Set([...s].filter((id) => !gone.has(id)));

function Thumb({ f }: { f: CleanFile }) {
  if (f.thumb)
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={apiUrl("/thumb", { bucket: f.bucketId, key: f.key })} alt="" loading="lazy" decoding="async" className="size-12 shrink-0 rounded-sm bg-sunken object-cover" />
    );
  return <FileIcon kind={fileKind(f.name)} />;
}

function FileLine({ f, hint, children }: { f: CleanFile; hint?: string; children?: React.ReactNode }) {
  const folder = f.key.slice(0, f.key.length - f.name.length).replace(/\/$/, "");
  return (
    <div className="flex min-h-14 items-center gap-3 py-2">
      <Thumb f={f} />
      <div className="min-w-0 flex-1">
        <Link href={fileHref(f.bucketName, f.key)} className="block font-semibold text-ink ellipsis no-underline hover:underline" title={f.key}>
          {f.name}
        </Link>
        <span className="block text-small text-muted ellipsis" title={`${f.bucketName}/${f.key}`}>
          {hint && <span className="font-semibold text-ink">{hint} · </span>}
          <span className="font-mono">{f.bucketName}/{folder}</span> · {formatBytes(f.size)} · <span title={formatWhen(f.lastModified)}>{formatShortDate(f.lastModified)}</span>
        </span>
      </div>
      {f.archived && <StatusMark state="archive" />}
      {children}
    </div>
  );
}

const READING_OFF = "Thumbnails are turned off on this server with DREY_THUMBNAILS=off, so Drey doesn’t read new photos to compare them. Photos it read before still show up here.";

function StillReading({ count, off }: { count: number; off?: boolean }) {
  if (off) {
    return (
      <p className="mt-3 flex items-center gap-2 text-small text-muted" role="status">
        <StatusDot tone="idle" srLabel="Off" />
        {READING_OFF}
      </p>
    );
  }
  if (!count) return null;
  return (
    <p className="mt-3 flex items-center gap-2 text-small text-muted" role="status">
      <StatusDot tone="busy" srLabel="Working" />
      Still looking at {plural(count, "photo", "photos")}. More may show up here as Drey reads them.
    </p>
  );
}

const TAB_INFO: Record<Tab, { label: string; icon: IconName; failed: string; loading: string; shape: CleanupShape }> = {
  dupes: { label: "Exact copies", icon: "copy", failed: "Couldn't look for copies", loading: "Looking for copies", shape: "rows" },
  alike: { label: "Look-alikes", icon: "photos", failed: "Couldn't look for look-alike photos", loading: "Looking for look-alike photos", shape: "groups" },
  blurry: { label: "Blurry", icon: "eye-off", failed: "Couldn't look for blurry photos", loading: "Looking for blurry photos", shape: "tiles" },
  screens: { label: "Screenshots", icon: "phone", failed: "Couldn't look for screenshots", loading: "Looking for screenshots", shape: "tiles" },
  videos: { label: "Big videos", icon: "video", failed: "Couldn't look for big videos", loading: "Looking for big videos", shape: "tiles" },
  large: { label: "Large files", icon: "meter", failed: "Couldn't list large files", loading: "Listing large files", shape: "rows" },
};

export default function CleanupPage() {
  return (
    <Suspense fallback={<CleanupSkeleton />}>
      <Cleanup />
    </Suspense>
  );
}

function MarkBar({ marked, suggested, keeps, onMark }: { marked: number; suggested: Set<string>; keeps: string; onMark: (next: Set<string>) => void }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
      <Button size="sm" icon="sparkle" onClick={() => onMark(suggested)} disabled={!suggested.size}>
        Mark suggestions
      </Button>
      {marked > 0 && (
        <Button size="sm" variant="ghost" onClick={() => onMark(new Set())}>
          Clear marks
        </Button>
      )}
      <p className="min-w-0 text-small text-muted" role="status">
        {marked ? "" : "Nothing is marked to delete. "}
        {suggested.size > 0 && `Mark suggestions keeps ${keeps} in each group and marks the other ${suggested.size === 1 ? "one" : n(suggested.size)}.`}
      </p>
    </div>
  );
}

function Cleanup() {
  const view = useSearchParams().get("view");
  const [tab, setTab] = useState<Tab>("dupes");
  const [dupes, setDupes] = useState<DupResp | null>(null);
  const [large, setLarge] = useState<LargeResp | null>(null);
  const [alike, setAlike] = useState<AlikeResp | null>(null);
  const [blurry, setBlurry] = useState<BlurryResp | null>(null);
  const [shots, setShots] = useState<ShotsResp | null>(null);
  const [videos, setVideos] = useState<VideosResp | null>(null);
  const [min, setMin] = useState(500 * MB);
  const [videoMin, setVideoMin] = useState(250 * MB);
  const [errors, setErrors] = useState<Partial<Record<Tab, string>>>({});
  const [drop, setDrop] = useState<Set<string>>(new Set());
  const [alikeDrop, setAlikeDrop] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [blurPicked, setBlurPicked] = useState<Set<string>>(new Set());
  const [shotPicked, setShotPicked] = useState<Set<string>>(new Set());
  const [videoPicked, setVideoPicked] = useState<Set<string>>(new Set());
  const videoAsk = useRef(0);
  const [confirm, setConfirm] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const failed = (t: Tab, err: unknown) => setErrors((e) => ({ ...e, [t]: errorText(err) }));
  const cleared = (t: Tab) => setErrors((e) => ({ ...e, [t]: undefined }));

  async function loadDupes() {
    try {
      const r = await api<DupResp>("/cleanup/duplicates");
      setDupes(r);
      setDrop((cur) => marksStillListed(cur, r.groups));
      cleared("dupes");
    } catch (err) {
      failed("dupes", err);
    }
  }

  async function loadLarge(size = min) {
    setLarge(null);
    try {
      const r = await api<LargeResp>(`/cleanup/large?min=${size}`);
      setLarge(r);
      setPicked(new Set());
      cleared("large");
    } catch (err) {
      failed("large", err);
    }
  }

  async function loadAlike() {
    try {
      const r = await api<AlikeResp>("/cleanup/look-alikes");
      setAlike(r);
      setAlikeDrop((cur) => marksStillListed(cur, r.groups));
      cleared("alike");
    } catch (err) {
      failed("alike", err);
    }
  }

  async function loadBlurry() {
    try {
      const r = await api<BlurryResp>("/cleanup/blurry");
      setBlurry(r);
      setBlurPicked((cur) => new Set([...cur].filter((id) => r.files.some((f) => idOf(f) === id))));
      cleared("blurry");
    } catch (err) {
      failed("blurry", err);
    }
  }

  async function loadShots() {
    try {
      const r = await api<ShotsResp>("/cleanup/screenshots");
      setShots(r);
      setShotPicked((cur) => new Set([...cur].filter((id) => r.files.some((f) => idOf(f) === id))));
      cleared("screens");
    } catch (err) {
      failed("screens", err);
    }
  }

  async function loadVideos(size = videoMin, keep = false) {
    const ask = ++videoAsk.current;
    if (!keep) setVideos(null);
    try {
      const r = await api<VideosResp>(`/cleanup/big-videos?min=${size}`);
      // A quicker answer for an older size must not replace the one just picked.
      if (ask !== videoAsk.current) return;
      setVideos(r);
      setVideoPicked((cur) => (keep ? new Set([...cur].filter((id) => r.files.some((f) => idOf(f) === id))) : new Set()));
      cleared("videos");
    } catch (err) {
      if (ask === videoAsk.current) failed("videos", err);
    }
  }

  const loaders: Record<Tab, () => Promise<void>> = { dupes: loadDupes, alike: loadAlike, blurry: loadBlurry, screens: loadShots, videos: () => loadVideos(), large: () => loadLarge() };
  const loadAll = () => Promise.all([loadDupes(), loadLarge(), loadAlike(), loadBlurry(), loadShots(), loadVideos(videoMin, true)]);

  useEffect(() => {
    const saved = savedVideoMin();
    setVideoMin(saved);
    void Promise.all([loadDupes(), loadLarge(), loadAlike(), loadBlurry(), loadShots(), loadVideos(saved)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setTab(TABS.find((t) => t === view) ?? "dupes");
  }, [view]);

  function pickTab(t: Tab) {
    setTab(t);
    const url = new URL(location.href);
    if (t === "dupes") url.searchParams.delete("view");
    else url.searchParams.set("view", t);
    history.replaceState(null, "", url);
  }

  const chosen = useMemo((): CleanFile[] => {
    if (tab === "dupes") return markedFiles(dupes?.groups ?? [], drop);
    if (tab === "alike") return markedFiles(alike?.groups ?? [], alikeDrop);
    if (tab === "blurry") return (blurry?.files ?? []).filter((f) => blurPicked.has(idOf(f)));
    if (tab === "screens") return (shots?.files ?? []).filter((f) => shotPicked.has(idOf(f)));
    if (tab === "videos") return (videos?.files ?? []).filter((f) => videoPicked.has(idOf(f)));
    return (large?.files ?? []).filter((f) => picked.has(idOf(f)));
  }, [tab, dupes, large, alike, blurry, shots, videos, drop, alikeDrop, picked, blurPicked, shotPicked, videoPicked]);
  const bytes = chosen.reduce((s, f) => s + f.size, 0);
  const barRef = useRef<HTMLDivElement>(null);
  useFloatFloor(barRef, chosen.length > 0);
  const recoverable = { dupes: dupes?.recoverable, alike: alike?.recoverable, blurry: blurry?.recoverable, screens: shots?.recoverable, videos: videos?.recoverable, large: large?.recoverable }[tab];
  const permanent = permanentCount(chosen, recoverable);

  function toggle(set: React.Dispatch<React.SetStateAction<Set<string>>>, id: string, on: boolean) {
    set((cur) => {
      const next = new Set(cur);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function keepAll(set: React.Dispatch<React.SetStateAction<Set<string>>>, files: CleanFile[]) {
    set((cur) => without(cur, new Set(files.map(idOf))));
  }

  function keepOnly(set: React.Dispatch<React.SetStateAction<Set<string>>>, files: CleanFile[], keep: CleanFile) {
    set((cur) => {
      const next = new Set(cur);
      for (const f of files) next.add(idOf(f));
      next.delete(idOf(keep));
      return next;
    });
  }

  function deleted(gone: Set<string>, done: number, failure: string | null) {
    for (const set of [setDrop, setAlikeDrop, setPicked, setBlurPicked, setShotPicked, setVideoPicked]) set((s) => without(s, gone));
    if (!failure) {
      toast.ok(`Deleted ${plural(done, "file", "files")}`, { description: permanent ? undefined : "They're in Recently deleted if you change your mind." });
    }
    void loadAll();
  }

  const counts: Record<Tab, number | null> = {
    dupes: dupes?.totalGroups ?? null,
    alike: alike?.totalGroups ?? null,
    blurry: blurry?.total ?? null,
    screens: shots?.total ?? null,
    videos: videos?.total ?? null,
    large: large?.total ?? null,
  };
  const loaded: Record<Tab, boolean> = { dupes: !!dupes, alike: !!alike, blurry: !!blurry, screens: !!shots, videos: !!videos, large: !!large };
  const tabError = errors[tab] ?? "";

  return (
    <div className={chosen.length ? "pb-36" : undefined}>
      <PageHeader title="Clean up" description="Find copies, look-alike and blurry photos, screenshots, big videos and very large files. Nothing is deleted until you confirm." />

      <div className="mt-5 flex flex-wrap items-center gap-2" role="group" aria-label="What to review">
        {TABS.map((t) => (
          <Chip key={t} icon={TAB_INFO[t].icon} selected={tab === t} onClick={() => pickTab(t)}>
            {TAB_INFO[t].label}
            {!!counts[t] && (
              <span className={cn("-mr-1 rounded-full px-1.5 text-caption font-semibold tnum", tab === t ? "bg-link text-paper" : "bg-sunken text-ink")}>
                <span className="sr-only">, </span>
                {n(counts[t]!)}
              </span>
            )}
          </Chip>
        ))}
      </div>

      {tab === "videos" && (
        <label className="mt-3 flex items-center gap-2 text-small text-muted">
          Videos bigger than
          <Select
            size="sm"
            value={String(videoMin)}
            onChange={(e) => {
              const v = Number(e.target.value);
              setVideoMin(v);
              saveVideoMin(v);
              void loadVideos(v);
            }}
          >
            {VIDEO_SIZES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </Select>
        </label>
      )}

      {tab === "large" && (
        <label className="mt-3 flex items-center gap-2 text-small text-muted">
          Bigger than
          <Select
            size="sm"
            value={String(min)}
            onChange={(e) => {
              const v = Number(e.target.value);
              setMin(v);
              void loadLarge(v);
            }}
          >
            {SIZES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </Select>
        </label>
      )}

      {tabError && (
        <Banner
          tone="bad"
          title={TAB_INFO[tab].failed}
          className="mt-5"
          action={
            <Button size="sm" icon="refresh" loading={retrying} onClick={() => (setRetrying(true), void loaders[tab]().finally(() => setRetrying(false)))}>
              Try again
            </Button>
          }
        >
          {tabError}
        </Banner>
      )}

      {!loaded[tab] && !tabError && (
        <div className="mt-5">
          <CleanupTabSkeleton shape={TAB_INFO[tab].shape} label={TAB_INFO[tab].loading} />
        </div>
      )}

      {tab === "dupes" && dupes && (
        <>
          {dupes.groups.length > 0 ? (
            <>
              <p className="mt-4 text-small text-muted" aria-live="polite">
                {plural(dupes.extraCopies, "extra copy", "extra copies")} take up {formatBytes(dupes.wasted)}. Copies match when they have the same size and the same content fingerprint. Choose Delete on the copies you don&apos;t need.
              </p>
              <MarkBar marked={drop.size} suggested={suggestedMarks(dupes.groups)} keeps="the oldest copy" onMark={setDrop} />
              {dupes.scanned === false && (
                <p className="mt-3 flex items-center gap-2 text-small text-muted" role="status">
                  <StatusDot tone="busy" srLabel="Working" />
                  Drey is still reading your storage. More copies may show up here.
                </p>
              )}
              <ul className="mt-4 grid gap-4">
                {dupes.groups.map((g) => {
                  const kept = g.files.filter((f) => !drop.has(idOf(f))).length;
                  return (
                    <li key={g.id}>
                      <Card as="section" padding="md" aria-label={g.files[0].name}>
                        <div className="flex flex-wrap items-center gap-2">
                          <b className="min-w-0 flex-1 text-body font-semibold text-ink ellipsis">{g.files[0].name}</b>
                          <Badge>{plural(g.count, "copy", "copies")}</Badge>
                          <span className="text-small text-muted">{formatBytes(g.size)} each</span>
                          <Button size="sm" variant="ghost" onClick={() => keepOnly(setDrop, g.files, g.files[0])}>
                            Keep only the oldest
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => keepAll(setDrop, g.files)} disabled={kept === g.files.length}>
                            Keep all
                          </Button>
                        </div>
                        <ul className="mt-2 divide-y divide-line">
                          {g.files.map((f, i) => {
                            const keep = !drop.has(idOf(f));
                            return (
                              <li key={idOf(f)}>
                                <FileLine f={f} hint={i === 0 ? "Oldest, suggested keep" : undefined}>
                                  <Segmented<"keep" | "delete">
                                    aria-label={`${f.bucketName}/${f.key}`}
                                    value={keep ? "keep" : "delete"}
                                    onValueChange={(v) => toggle(setDrop, idOf(f), v === "delete")}
                                    options={[
                                      { value: "keep", label: "Keep" },
                                      { value: "delete", label: "Delete" },
                                    ]}
                                  />
                                </FileLine>
                              </li>
                            );
                          })}
                        </ul>
                        {kept === 0 && (
                          <Banner
                            tone="warn"
                            title="Every copy is set to delete"
                            className="mt-3"
                            action={
                              <Button size="sm" onClick={() => toggle(setDrop, idOf(g.files[0]), false)}>
                                Keep the oldest
                              </Button>
                            }
                          >
                            This file will be gone from your storage.
                          </Banner>
                        )}
                      </Card>
                    </li>
                  );
                })}
              </ul>
              {dupes.totalGroups > dupes.groups.length && (
                <p className="mt-4 text-small text-muted">
                  Showing the {n(dupes.groups.length)} groups that free the most space. Clean these up to see the next ones.
                </p>
              )}
            </>
          ) : (
            <EmptyState
              pose={dupes.scanned === false ? "searching" : "celebrating"}
              drawKey="cleanup-copies"
              className="mt-5"
              title={dupes.scanned === false ? "No exact copies found so far" : "No exact copies"}
              description={
                dupes.scanned === false
                  ? "Drey is still reading your storage, so copies can still turn up here. The list is complete once reading finishes."
                  : "Every file in your storage is one of a kind. Copies show up here after the next scan if any appear."
              }
            />
          )}
        </>
      )}

      {tab === "alike" && alike && (
        <>
          {alike.groups.length > 0 ? (
            <>
              <p className="mt-4 text-small text-muted" aria-live="polite">
                {plural(alike.totalGroups, "group of photos looks", "groups of photos look")} almost the same, like bursts and retakes. Ticked photos stay, and every photo starts ticked: untick the ones you don&apos;t need.
              </p>
              <MarkBar marked={alikeDrop.size} suggested={suggestedMarks(alike.groups)} keeps="the sharpest photo, or the largest when they are equally sharp," onMark={setAlikeDrop} />
              <StillReading count={alike.unread} off={alike.readingOff} />
              <ul className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {alike.groups.map((g) => (
                  <li key={g.id}>
                    <LookAlikeCard
                      group={g}
                      drop={alikeDrop}
                      onToggle={(f) => toggle(setAlikeDrop, idOf(f), !alikeDrop.has(idOf(f)))}
                      onKeepAll={() => keepAll(setAlikeDrop, g.files)}
                      onKeepBest={() => keepOnly(setAlikeDrop, g.files, g.files[0])}
                    />
                  </li>
                ))}
              </ul>
              {alike.totalGroups > alike.groups.length && (
                <p className="mt-4 text-small text-muted">
                  Showing the {n(alike.groups.length)} groups that free the most space. Clean these up to see the next ones.
                </p>
              )}
            </>
          ) : (
            <>
              {alike.readingOff ? (
                <EmptyState pose="sleeping" drawKey="cleanup-alike" className="mt-5" title="Not reading photos" description={READING_OFF} />
              ) : (
                <>
                  <StillReading count={alike.unread} />
                  <EmptyState
                    pose={alike.unread ? "searching" : "celebrating"}
                    drawKey="cleanup-alike"
                    className="mt-5"
                    title={alike.unread ? "Still looking" : "No look-alikes"}
                    description={alike.unread ? "Drey compares photos once it has read them. Check back in a little while." : "None of your photos look almost the same as another one."}
                  />
                </>
              )}
            </>
          )}
        </>
      )}

      {tab === "blurry" && blurry && (
        <>
          {blurry.files.length > 0 ? (
            <>
              <p className="mt-4 text-small text-muted" aria-live="polite">
                {plural(blurry.total, "photo looks", "photos look")} out of focus or shaken, {formatBytes(blurry.bytes)} in all. Plain walls, sky and dark shots can show up too, so pick only the ones you don&apos;t need.
              </p>
              <StillReading count={blurry.unread} off={blurry.readingOff} />
              <PhotoPickGrid files={blurry.files} picked={blurPicked} setPicked={setBlurPicked} label="Blurry photos" caption={(f) => <>{formatBytes(f.size)} · {fileWhen(f)}</>} />
              {blurry.total > blurry.files.length && <p className="mt-4 text-small text-muted">Showing the {n(blurry.files.length)} blurriest. Clean these up to see the rest.</p>}
            </>
          ) : (
            <>
              {blurry.readingOff ? (
                <EmptyState pose="sleeping" drawKey="cleanup-blurry" className="mt-5" title="Not reading photos" description={READING_OFF} />
              ) : (
                <>
                  <StillReading count={blurry.unread} />
                  <EmptyState
                    pose={blurry.unread ? "searching" : "celebrating"}
                    drawKey="cleanup-blurry"
                    className="mt-5"
                    title={blurry.unread ? "Still looking" : "Nothing blurry"}
                    description={blurry.unread ? "Drey checks each photo for blur once it has read it. Check back in a little while." : "Every photo Drey has read looks sharp enough."}
                  />
                </>
              )}
            </>
          )}
        </>
      )}

      {tab === "screens" && shots && (
        <>
          {shots.files.length > 0 ? (
            <>
              <p className="mt-4 text-small text-muted" aria-live="polite">
                {plural(shots.total, "screenshot", "screenshots")}, {formatBytes(shots.bytes)} in all. Found by their names, their folder, or a picture the exact size of a phone or computer screen.
              </p>
              <PhotoPickGrid
                files={shots.files}
                picked={shotPicked}
                setPicked={setShotPicked}
                label="Screenshots"
                caption={(f) => (
                  <>
                    {f.width && f.height ? `${f.width} × ${f.height} · ` : ""}
                    {formatBytes(f.size)} · {fileWhen(f)}
                  </>
                )}
              />
              {shots.total > shots.files.length && <p className="mt-4 text-small text-muted">Showing the {n(shots.files.length)} oldest. Clean these up to see the rest.</p>}
            </>
          ) : (
            <EmptyState pose="celebrating" drawKey="cleanup-screens" className="mt-5" title="No screenshots" description="Nothing in your storage looks like a screenshot." />
          )}
        </>
      )}

      {tab === "videos" && videos && (
        <>
          {videos.files.length > 0 ? (
            <>
              <p className="mt-4 text-small text-muted" aria-live="polite">
                {plural(videos.total, "video is", "videos are")} bigger than {sizeLabel(videos.min, VIDEO_SIZES)}, {formatBytes(videos.bytes)} in all. Pick the ones you no longer need.
              </p>
              <PhotoPickGrid
                files={videos.files}
                picked={videoPicked}
                setPicked={setVideoPicked}
                label="Big videos"
                caption={(f) => (
                  <>
                    {(f as VideoFile).duration ? `${videoLength((f as VideoFile).duration!)} · ` : ""}
                    {formatBytes(f.size)} · {fileWhen(f)}
                  </>
                )}
              />
              {videos.total > videos.files.length && <p className="mt-4 text-small text-muted">Showing the {n(videos.files.length)} biggest. Delete some or pick a bigger size to see the rest.</p>}
            </>
          ) : (
            <EmptyState
              pose="celebrating"
              drawKey="cleanup-videos"
              className="mt-5"
              title="No big videos"
              description={`No video is bigger than ${sizeLabel(videos.min, VIDEO_SIZES)}.${videos.min > VIDEO_SIZES[0].value ? " Try a smaller size." : ""}`}
            />
          )}
        </>
      )}

      {tab === "large" && large && (
        <>
          {large.files.length > 0 ? (
            <>
              <p className="mt-4 text-small text-muted" aria-live="polite">
                {plural(large.total, "file is", "files are")} bigger than {SIZES.find((s) => s.value === large.min)?.label ?? formatBytes(large.min)}, {formatBytes(large.bytes)} in all. Pick the ones you no longer need.
              </p>
              <Card padding="none" className="mt-4 px-4">
                <div className="flex min-h-12 items-center gap-3 border-b border-line">
                  <Checkbox
                    label="Select all"
                    checked={picked.size > 0 && picked.size === large.files.length}
                    indeterminate={picked.size > 0 && picked.size < large.files.length}
                    onCheckedChange={(on) => setPicked(on ? new Set(large.files.map(idOf)) : new Set())}
                  />
                </div>
                <ul className="divide-y divide-line">
                  {large.files.map((f) => (
                    <li key={idOf(f)} className="flex items-center gap-3">
                      <Checkbox aria-label={`Select ${f.name}`} checked={picked.has(idOf(f))} onCheckedChange={(on) => toggle(setPicked, idOf(f), on)} />
                      <div className="min-w-0 flex-1">
                        <FileLine f={f} />
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
              {large.total > large.files.length && <p className="mt-4 text-small text-muted">Showing the {n(large.files.length)} biggest. Delete some or pick a bigger size to see the rest.</p>}
            </>
          ) : (
            <EmptyState
              pose="celebrating"
              drawKey="cleanup-large"
              className="mt-5"
              title="Nothing that big"
              description={`No file is bigger than ${SIZES.find((s) => s.value === large.min)?.label ?? formatBytes(large.min)}. Try a smaller size.`}
            />
          )}
        </>
      )}

      <Leave>
        {chosen.length > 0 && (
          <div
            role="region"
            ref={barRef}
            aria-label="Delete picked files"
            className="fixed inset-x-3 bottom-[calc(var(--bottombar-height)+12px+var(--safe-bottom))] z-30 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface p-3 pl-4 shadow-xl motion-safe:animate-rise-in motion-safe:group-data-[leaving]/leave:animate-leave md:inset-x-auto md:bottom-[calc(28px+var(--safe-bottom))] md:left-1/2 md:max-w-[calc(100vw-48px)] md:-translate-x-1/2"
          >
            <p className="min-w-0 flex-1 text-body text-ink" aria-live="polite">
              <b className="font-semibold">{plural(chosen.length, "file", "files")}</b> <span className="text-muted">· {formatBytes(bytes)}</span>
            </p>
            <Button variant="danger" icon="trash" onClick={() => setConfirm(true)} className="max-md:w-full">
              Delete {plural(chosen.length, "file", "files")}
            </Button>
          </div>
        )}
      </Leave>

      <CleanupDeleteDialog open={confirm} onOpenChange={setConfirm} files={chosen} recoverable={recoverable} onDeleted={deleted} />
    </div>
  );
}
