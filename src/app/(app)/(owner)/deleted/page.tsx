"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api, errorText } from "@/client/api";
import { formatBytes, formatEnds, formatRelative, formatWhen } from "@/client/format";
import {
  Avatar,
  Badge,
  Banner,
  Button,
  Checkbox,
  EmptyState,
  FileName,
  IconButton,
  InlinePanel,
  Menu,
  PageHeader,
  Select,
  Table,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from "@/components/ui";
import { exitRows } from "@/components/admin/rows";
import { DeletedTableSkeleton } from "./loading";

type Item = { type: "deleted" | "version"; key: string; name: string; deletedAt: number; versionId: string; size: number | null; deletedBy: string | null; goneAt: number | null; group: string | null };
type Bucket = { id: number; name: string; versioning: string | null; provider?: "aws" | "r2" };
type Row = { id: string; items: Item[]; label: string; group: boolean };

const COLUMNS = "28px minmax(0,1fr) 170px 150px 150px 132px";
const TABLET_COLUMNS = "28px minmax(0,1fr) 150px 132px";
const PHONE_COLUMNS = "28px minmax(0,1fr) auto";
const TABLET_GRID = "md:max-xl:grid-cols-(--cols-md)";
const TABLET_HIDE = "md:max-xl:hidden";
const WEEK = 7 * 86400_000;

const parentOf = (k: string) => k.slice(0, k.lastIndexOf("/") + 1);
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

function GoneFor({ at }: { at: number | null }) {
  if (!at) return <span className="text-muted">Kept until you delete it</span>;
  return (
    <span className={at - Date.now() < WEEK ? "text-bad" : "text-muted"} title={formatEnds(at)}>
      {formatRelative(at)}
    </span>
  );
}

export default function DeletedPage() {
  const [buckets, setBuckets] = useState<Bucket[]>([]);
  const [bucket, setBucket] = useState<number | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [next, setNext] = useState<{ keyMarker: string; versionIdMarker: string } | null>(null);
  const [versioning, setVersioning] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [purge, setPurge] = useState<Row[] | null>(null);
  const [error, setError] = useState<{ message: string; retry: () => void } | null>(null);
  const [loading, setLoading] = useState(false);
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  const purgeRef = useRef<HTMLDivElement>(null);

  const loadBuckets = () =>
    api<{ buckets: Bucket[] }>("/buckets").then((r) => {
      setBuckets(r.buckets);
      setBucket((b) => b ?? r.buckets[0]?.id ?? null);
      setReady(true);
    });

  const firstLoad = () => loadBuckets().catch((err) => setError({ message: errorText(err), retry: () => void firstLoad() }));

  useEffect(() => {
    void firstLoad();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function load(more?: { keyMarker: string; versionIdMarker: string }) {
    if (!bucket) return;
    setLoading(true);
    try {
      const r = await api(`/deleted?${new URLSearchParams({ bucket: String(bucket), ...(more ?? {}) })}`);
      setError(null);
      setLoaded(bucket);
      setVersioning(r.versioning);
      setItems((prev) => (more ? [...prev, ...r.items] : r.items));
      setNext(r.next);
      if (!more) setSelected(new Set());
    } catch (err) {
      setError({ message: errorText(err), retry: () => void load(more) });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bucket]);

  useEffect(() => {
    if (purge) purgeRef.current?.focus();
  }, [purge]);

  const rows: Row[] = useMemo(() => {
    const out: Row[] = [];
    const groups = new Map<string, Row>();
    for (const i of items) {
      if (i.group) {
        const g = groups.get(i.group);
        if (g) g.items.push(i);
        else {
          const row = { id: "g:" + i.group, items: [i], label: i.group.replace(/\/$/, "").split("/").pop()!, group: true };
          groups.set(i.group, row);
          out.push(row);
        }
      } else out.push({ id: `${i.key}:${i.versionId}`, items: [i], label: i.name, group: false });
    }
    return out;
  }, [items]);

  const chosenRows = rows.filter((r) => selected.has(r.id));
  const chosen = chosenRows.flatMap((r) => r.items);

  async function run(path: "restore" | "purge", target: Row[], tag: string) {
    const list = target.flatMap((r) => r.items);
    setError(null);
    setBusy(tag);
    try {
      const r = await api(`/deleted/${path}`, { body: { bucket, items: list.map((i) => ({ key: i.key, versionId: i.versionId, type: i.type })) } });
      toast.ok(path === "restore" ? `Restored ${plural(r.restored.length, "file", "files")}` : `Deleted ${plural(r.removed, "version", "versions")} for good`);
      setPurge(null);
      const ids = new Set(target.map((t) => t.id));
      exitRows(
        tableRef.current,
        (el) => ids.has(el.dataset.exitRow ?? ""),
        () => {
          flushSync(() => setItems((prev) => prev.filter((i) => !list.includes(i))));
          void load();
        },
      );
    } catch (err) {
      setError({ message: errorText(err), retry: () => void run(path, target, tag) });
    } finally {
      setBusy(null);
    }
  }

  async function turnOnVersioning(b: Bucket) {
    setBusy("v" + b.id);
    try {
      await api(`/buckets/${b.id}/versioning`, { body: {} });
      await loadBuckets();
    } catch (err) {
      setError({ message: errorText(err), retry: () => void turnOnVersioning(b) });
    } finally {
      setBusy(null);
    }
  }

  const toggle = (id: string, on: boolean) => {
    const s = new Set(selected);
    if (on) s.add(id);
    else s.delete(id);
    setSelected(s);
  };

  const current = buckets.find((b) => b.id === bucket);
  // What's on screen belongs to another storage until the chosen one has answered.
  const fresh = loaded === bucket;
  const allChosen = rows.length > 0 && chosenRows.length === rows.length;
  const showSelection = chosen.length > 0 && !purge;
  const selectionActions = (compact?: boolean) => (
    <>
      <Button type="button" icon="trash" onClick={() => setPurge(chosenRows)}>
        {compact ? "Delete…" : `Delete ${chosen.length} forever…`}
      </Button>
      <Button type="button" variant="primary" icon="restore" loading={busy === "bulk"} onClick={() => run("restore", chosenRows, "bulk")}>
        {busy === "bulk" ? "Restoring" : compact ? "Restore" : `Restore ${chosen.length}`}
      </Button>
    </>
  );
  const purgeCount = purge?.reduce((n, r) => n + r.items.length, 0) ?? 0;

  return (
    <div className="page-wide pb-8">
      <PageHeader title="Recently deleted" actions={showSelection && <div className="flex gap-2 max-md:hidden">{selectionActions()}</div>} />

      <div className="mb-4 flex flex-col gap-3">
        <Banner tone="info">
          Deleted files stay in your storage as older versions until your clean-up rule removes them. Restore puts a file back where it was. If something new is there now, Drey keeps both.
        </Banner>
        {buckets
          .filter((b) => b.versioning !== "Enabled")
          .map((b) =>
            b.provider === "r2" ? (
              <Banner key={b.id} tone="warn" title={`${b.name} is on Cloudflare R2`}>
                R2 doesn&apos;t keep deleted files, so files deleted there are gone for good and never show here.
              </Banner>
            ) : (
              <Banner
                key={b.id}
                tone="warn"
                title={`“Keep deleted files” is off for ${b.name}`}
                action={
                  <Button type="button" size="sm" icon="versions" loading={busy === "v" + b.id} onClick={() => turnOnVersioning(b)}>
                    Turn on
                  </Button>
                }
              >
                Files deleted there can&apos;t come back. Turn it on so the next ones can.
              </Banner>
            ),
          )}
        {error && (
          <Banner
            tone="bad"
            action={
              <Button type="button" size="sm" icon="refresh" loading={loading} onClick={error.retry}>
                Try again
              </Button>
            }
          >
            {error.message}
          </Banner>
        )}
      </div>

      {buckets.length > 1 && (
        <label className="mb-4 flex items-center gap-2 text-small font-semibold text-ink">
          Storage
          <Select size="sm" value={bucket ?? ""} onChange={(e) => setBucket(Number(e.target.value))}>
            {buckets.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </label>
      )}

      {purge && (
        <div ref={purgeRef} tabIndex={-1} className="mb-4 rounded-lg outline-none">
          <InlinePanel
            tone="bad"
            icon="trash"
            title={`Delete ${plural(purgeCount, "file", "files")} forever?`}
            description="They're gone for good straight away, with every older version you picked. Nobody can restore them, not even you."
            onClose={() => setPurge(null)}
            footer={
              <>
                <Button type="button" onClick={() => setPurge(null)}>
                  Keep them
                </Button>
                <Button type="button" variant="danger" icon="trash" loading={busy === "purge"} onClick={() => run("purge", purge, "purge")}>
                  {busy === "purge" ? "Deleting" : `Delete ${purgeCount.toLocaleString("en-GB")} forever`}
                </Button>
              </>
            }
          >
            <p className="mb-2 text-label tracking-[0.06em] text-bad uppercase">Can&apos;t be undone</p>
            <ul className="overflow-hidden rounded-lg border border-line">
              {purge.slice(0, 5).map((r) => (
                <li key={r.id} className="flex items-center gap-3 border-t border-line px-4 py-2 first:border-t-0">
                  <FileName name={r.group ? r.label + "/" : r.label} className="min-w-0 flex-1" />
                  <span className="shrink-0 text-small text-muted">{r.group ? plural(r.items.length, "file", "files") : r.items[0].type === "version" ? "Older version" : formatBytes(r.items[0].size)}</span>
                </li>
              ))}
              {purge.length > 5 && <li className="border-t border-line px-4 py-2.5 text-small text-muted">and {plural(purge.length - 5, "more item", "more items")}</li>}
            </ul>
          </InlinePanel>
        </div>
      )}

      {versioning && current?.versioning === "Enabled" && fresh && !loading && !items.length && (
        <EmptyState size="compact" pose="sleeping" drawKey="deleted" title="Nothing deleted recently" description="Files you delete wait here until they're gone for good." />
      )}

      {!items.length && !error && (!ready || (bucket !== null && (loading || !fresh))) && <DeletedTableSkeleton label="Reading versions" />}

      {rows.length > 0 && (
        <div
          ref={tableRef}
          style={{ "--cols-md": TABLET_COLUMNS } as React.CSSProperties}
          aria-busy={(loading && !fresh) || undefined}
          className="busy-dim"
        >
          <Table label="Recently deleted">
            <TableHeader columns={COLUMNS} phoneColumns={PHONE_COLUMNS} className={`tracking-[0.06em] uppercase ${TABLET_GRID}`}>
              <TableHead>
                <Checkbox
                  aria-label="Select everything shown"
                  checked={allChosen}
                  indeterminate={chosenRows.length > 0 && !allChosen}
                  onCheckedChange={(on) => setSelected(on ? new Set(rows.map((r) => r.id)) : new Set())}
                />
              </TableHead>
              <TableHead>Name</TableHead>
              <TableHead hideOnPhone className={TABLET_HIDE}>
                Was in
              </TableHead>
              <TableHead hideOnPhone className={TABLET_HIDE}>
                Deleted by
              </TableHead>
              <TableHead hideOnPhone>Gone for good</TableHead>
              <TableHead align="end">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableHeader>
            {rows.map((r) => {
              const first = r.items[0];
              const was = r.group ? parentOf(first.group!.slice(0, -1)) || "/" : parentOf(first.key) || "/";
              const by = first.type === "version" ? null : first.deletedBy;
              const isOn = selected.has(r.id);
              const sub = [r.group ? plural(r.items.length, "file", "files") : formatBytes(first.size), `Deleted ${formatWhen(first.deletedAt, { style: "sentence" })}`].join(" · ");
              return (
                <TableRow key={r.id} data-exit-row={r.id} columns={COLUMNS} phoneColumns={PHONE_COLUMNS} selected={isOn} className={`py-2 ${TABLET_GRID}`}>
                  <TableCell>
                    <Checkbox aria-label={`Select ${r.label}`} checked={isOn} onCheckedChange={(on) => toggle(r.id, on)} />
                  </TableCell>
                  <TableCell>
                    <span className="flex min-w-0 items-center gap-2">
                      <FileName name={r.group ? r.label + "/" : r.label} sub={sub} className="min-w-0" />
                      {first.type === "version" && <Badge className="max-sm:hidden">Older version</Badge>}
                    </span>
                    <span className="mt-1 block pl-12 text-caption text-muted xl:hidden">
                      {first.type === "version" && <span className="sm:hidden">Older version · </span>}
                      <span className="font-mono">{was}</span>
                      <span className="md:hidden">
                        {" · "}
                        <GoneFor at={first.goneAt} />
                      </span>
                      {by && <span className="max-md:hidden"> · Deleted by {by}</span>}
                    </span>
                  </TableCell>
                  <TableCell hideOnPhone muted className={TABLET_HIDE}>
                    <span className="block font-mono text-small ellipsis" title={was}>
                      {was}
                    </span>
                  </TableCell>
                  <TableCell hideOnPhone className={TABLET_HIDE}>
                    {first.type === "version" ? (
                      <span className="text-small text-muted">Replaced by a newer upload</span>
                    ) : by ? (
                      <span className="flex min-w-0 items-center gap-2">
                        <Avatar name={by} seed={by} size="sm" decorative />
                        <span className="ellipsis">{by}</span>
                      </span>
                    ) : (
                      <span className="text-muted">Outside Drey</span>
                    )}
                  </TableCell>
                  <TableCell hideOnPhone className="text-small">
                    <GoneFor at={first.goneAt} />
                  </TableCell>
                  <TableCell align="end" className="items-center gap-1">
                    <Button type="button" size="sm" loading={busy === "row" + r.id} onClick={() => run("restore", [r], "row" + r.id)}>
                      Restore
                    </Button>
                    <Menu
                      align="end"
                      trigger={<IconButton icon="more" label={`More for ${r.label}`} dense variant="ghost" />}
                      items={[{ label: "Delete forever…", icon: "trash", danger: true, onSelect: () => setPurge([r]) }]}
                    />
                  </TableCell>
                </TableRow>
              );
            })}
          </Table>
        </div>
      )}

      {next && items.length > 0 && (
        <div className="mt-6 flex justify-center">
          <Button type="button" loading={loading} onClick={() => load(next)}>
            {loading ? "Loading more" : "Load more"}
          </Button>
        </div>
      )}

      {showSelection && (
        <div className="sticky bottom-[calc(var(--bottombar-height)+12px+var(--safe-bottom)+var(--tray-height,0px))] z-10 mt-4 flex items-center gap-2 rounded-lg border border-line bg-surface p-3 shadow-lg md:hidden">
          <span className="flex-1 text-small font-semibold text-ink">{plural(chosen.length, "file", "files")} chosen</span>
          {selectionActions(true)}
        </div>
      )}
    </div>
  );
}
