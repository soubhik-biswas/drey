"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { api, apiUrl, errorText } from "@/client/api";
import { fileHref, formatBytes, formatShortDate, formatWhen } from "@/client/format";
import { Badge, Banner, Button, Card, Checkbox, ConfirmDialog, EmptyState, FileIcon, PageHeader, Segmented, Select, SkeletonRows, StatusMark, fileKind, toast } from "@/components/ui";

type CleanFile = { bucketId: number; bucketName: string; key: string; name: string; size: number; kind: string; lastModified: number; archived: boolean; thumb: boolean };
type DupGroup = { id: string; size: number; count: number; wasted: number; files: CleanFile[] };
type DupResp = { groups: DupGroup[]; totalGroups: number; wasted: number; extraCopies: number; recoverable: Record<number, boolean> };
type LargeResp = { min: number; files: CleanFile[]; total: number; bytes: number; recoverable: Record<number, boolean> };
type Tab = "dupes" | "large";

const MB = 1024 ** 2;
const SIZES = [
  { value: 100 * MB, label: "100 MB" },
  { value: 250 * MB, label: "250 MB" },
  { value: 500 * MB, label: "500 MB" },
  { value: 1024 * MB, label: "1 GB" },
  { value: 5120 * MB, label: "5 GB" },
];

const idOf = (f: CleanFile) => `${f.bucketId}:${f.key}`;
const n = (v: number) => v.toLocaleString("en-GB");
const plural = (v: number, one: string, many: string) => `${n(v)} ${v === 1 ? one : many}`;

function Thumb({ f }: { f: CleanFile }) {
  if (f.thumb)
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={apiUrl("/thumb", { bucket: f.bucketId, key: f.key })} alt="" loading="lazy" decoding="async" className="size-12 shrink-0 rounded-sm bg-sunken object-cover" />
    );
  return <FileIcon kind={fileKind(f.name)} />;
}

function FileLine({ f, children }: { f: CleanFile; children?: React.ReactNode }) {
  const folder = f.key.slice(0, f.key.length - f.name.length).replace(/\/$/, "");
  return (
    <div className="flex min-h-14 items-center gap-3 py-2">
      <Thumb f={f} />
      <div className="min-w-0 flex-1">
        <Link href={fileHref(f.bucketName, f.key)} className="block font-semibold text-ink ellipsis no-underline hover:underline" title={f.key}>
          {f.name}
        </Link>
        <span className="block text-small text-muted ellipsis" title={`${f.bucketName}/${f.key}`}>
          <span className="font-mono">{f.bucketName}/{folder}</span> · {formatBytes(f.size)} · <span title={formatWhen(f.lastModified)}>{formatShortDate(f.lastModified)}</span>
        </span>
      </div>
      {f.archived && <StatusMark state="archive" />}
      {children}
    </div>
  );
}

export default function CleanupPage() {
  const [tab, setTab] = useState<Tab>("dupes");
  const [dupes, setDupes] = useState<DupResp | null>(null);
  const [large, setLarge] = useState<LargeResp | null>(null);
  const [min, setMin] = useState(500 * MB);
  const [error, setError] = useState<{ tab: Tab; message: string } | null>(null);
  const [drop, setDrop] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState(false);

  async function loadDupes() {
    try {
      const r = await api<DupResp>("/cleanup/duplicates");
      setDupes(r);
      setDrop(new Set(r.groups.flatMap((g) => g.files.slice(1).map(idOf))));
      setError((e) => (e?.tab === "dupes" ? null : e));
    } catch (err) {
      setError({ tab: "dupes", message: errorText(err) });
    }
  }

  async function loadLarge(size = min) {
    setLarge(null);
    try {
      const r = await api<LargeResp>(`/cleanup/large?min=${size}`);
      setLarge(r);
      setPicked(new Set());
      setError((e) => (e?.tab === "large" ? null : e));
    } catch (err) {
      setError({ tab: "large", message: errorText(err) });
    }
  }

  useEffect(() => {
    void loadDupes();
    void loadLarge();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chosen = useMemo(() => {
    if (tab === "dupes") return (dupes?.groups ?? []).flatMap((g) => g.files.filter((f) => drop.has(idOf(f))));
    return (large?.files ?? []).filter((f) => picked.has(idOf(f)));
  }, [tab, dupes, large, drop, picked]);
  const bytes = chosen.reduce((s, f) => s + f.size, 0);
  const recoverable = tab === "dupes" ? dupes?.recoverable : large?.recoverable;
  const permanent = chosen.filter((f) => !recoverable?.[f.bucketId]).length;

  function setCopy(f: CleanFile, keep: boolean) {
    setDrop((cur) => {
      const next = new Set(cur);
      if (keep) next.delete(idOf(f));
      else next.add(idOf(f));
      return next;
    });
  }

  function keepAll(g: DupGroup) {
    setDrop((cur) => {
      const next = new Set(cur);
      for (const f of g.files) next.delete(idOf(f));
      return next;
    });
  }

  async function runDelete() {
    const byBucket = new Map<number, CleanFile[]>();
    for (const f of chosen) byBucket.set(f.bucketId, [...(byBucket.get(f.bucketId) ?? []), f]);
    let done = 0;
    const gone = new Set<string>();
    try {
      for (const [bucket, files] of byBucket) {
        for (let i = 0; i < files.length; i += 500) {
          const part = files.slice(i, i + 500);
          await api("/files/delete", { body: { bucket, keys: part.map((f) => f.key) } });
          done += part.length;
          for (const f of part) gone.add(idOf(f));
        }
      }
    } catch (err) {
      const clean = (s: Set<string>) => new Set([...s].filter((id) => !gone.has(id)));
      setDrop(clean);
      setPicked(clean);
      if (done) void (tab === "dupes" ? loadDupes() : loadLarge());
      throw new Error(done ? `Deleted ${plural(done, "file", "files")}, then stopped: ${errorText(err)}` : errorText(err));
    }
    toast.ok(`Deleted ${plural(done, "file", "files")}`, {
      description: permanent ? undefined : "They're in Recently deleted if you change your mind.",
    });
    await Promise.all([loadDupes(), loadLarge()]);
  }

  const loadingTab = tab === "dupes" ? !dupes : !large;
  const tabError = error?.tab === tab ? error.message : "";

  return (
    <div className={chosen.length ? "pb-36" : undefined}>
      <PageHeader title="Clean up" description="Find exact copies and very large files. Nothing is deleted until you confirm." />

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Segmented<Tab>
          aria-label="What to review"
          value={tab}
          onValueChange={setTab}
          options={[
            { value: "dupes", label: dupes ? `Exact copies · ${n(dupes.totalGroups)}` : "Exact copies", icon: "copy" },
            { value: "large", label: large ? `Large files · ${n(large.total)}` : "Large files", icon: "meter" },
          ]}
        />
        {tab === "large" && (
          <label className="flex items-center gap-2 text-small text-muted">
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
      </div>

      {tabError && (
        <Banner
          tone="bad"
          title={tab === "dupes" ? "Couldn't look for copies" : "Couldn't list large files"}
          className="mt-5"
          action={
            <Button size="sm" icon="refresh" onClick={() => void (tab === "dupes" ? loadDupes() : loadLarge())}>
              Try again
            </Button>
          }
        >
          {tabError}
        </Banner>
      )}

      {loadingTab && !tabError && (
        <div className="mt-5">
          <SkeletonRows rows={5} label={tab === "dupes" ? "Looking for copies" : "Listing large files"} />
        </div>
      )}

      {tab === "dupes" && dupes && (
        <>
          {dupes.groups.length > 0 ? (
            <>
              <p className="mt-4 text-small text-muted" aria-live="polite">
                {plural(dupes.extraCopies, "extra copy", "extra copies")} take up {formatBytes(dupes.wasted)}. Copies match when they have the same size and the same content fingerprint. The oldest copy is kept unless you pick another.
              </p>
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
                          <Button size="sm" variant="ghost" onClick={() => keepAll(g)} disabled={kept === g.count}>
                            Keep all
                          </Button>
                        </div>
                        <ul className="mt-2 divide-y divide-line">
                          {g.files.map((f) => {
                            const keep = !drop.has(idOf(f));
                            return (
                              <li key={idOf(f)}>
                                <FileLine f={f}>
                                  <Segmented<"keep" | "delete">
                                    aria-label={`${f.bucketName}/${f.key}`}
                                    value={keep ? "keep" : "delete"}
                                    onValueChange={(v) => setCopy(f, v === "keep")}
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
                              <Button size="sm" onClick={() => setCopy(g.files[0], true)}>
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
            <EmptyState pose="celebrating" drawKey="cleanup-copies" className="mt-5" title="No exact copies" description="Every file in your storage is one of a kind. Copies show up here after the next scan if any appear." />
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
                      <Checkbox
                        aria-label={`Select ${f.name}`}
                        checked={picked.has(idOf(f))}
                        onCheckedChange={(on) =>
                          setPicked((cur) => {
                            const next = new Set(cur);
                            if (on) next.add(idOf(f));
                            else next.delete(idOf(f));
                            return next;
                          })
                        }
                      />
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

      {chosen.length > 0 && (
        <div
          role="region"
          aria-label="Delete picked files"
          className="fixed inset-x-3 bottom-[calc(var(--bottombar-height)+12px+var(--safe-bottom))] z-30 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface p-3 pl-4 shadow-xl motion-safe:animate-rise-in md:inset-x-auto md:bottom-[calc(28px+var(--safe-bottom))] md:left-1/2 md:max-w-[calc(100vw-48px)] md:-translate-x-1/2"
        >
          <p className="min-w-0 flex-1 text-body text-ink" aria-live="polite">
            <b className="font-semibold">{plural(chosen.length, "file", "files")}</b> <span className="text-muted">· {formatBytes(bytes)}</span>
          </p>
          <Button variant="primary" icon="trash" onClick={() => setConfirm(true)} className="max-md:w-full">
            Delete {plural(chosen.length, "file", "files")}
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        tone="danger"
        title={`Delete ${plural(chosen.length, "file", "files")}?`}
        description={
          permanent === 0
            ? `They go to Recently deleted, where you can bring them back. The ${formatBytes(bytes)} is freed once they're cleared from there.`
            : permanent === chosen.length
              ? `This frees ${formatBytes(bytes)}. Your storage doesn't keep deleted files, so this can't be undone.`
              : `${plural(permanent, "file is", "files are")} in storage that doesn't keep deleted files and can't be brought back. The rest go to Recently deleted.`
        }
        confirmLabel={`Delete ${plural(chosen.length, "file", "files")}`}
        onConfirm={runDelete}
      />
    </div>
  );
}
