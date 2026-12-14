"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, errorText } from "@/client/api";
import { formatBytes, formatTime, formatWhen } from "@/client/format";
import { zoneLabel } from "@/client/time-zones";
import { Badge, Banner, Button, Card, CardHeader, Field, Input, PageHeader, Select, Spinner, StatusDot, Switch, toast } from "@/components/ui";
import { SafetySkeleton } from "./loading";
import { PendingMovesSummary } from "@/components/storage/PendingMoves";
import { useScrollToHash } from "@/client/hash";

type Backup = { file: string; size: number; createdAt: number; reason: "scheduled" | "manual"; stored: { bucketId: number; path: string } | null; storeError: string | null };
type Counts = { files: number; folders: number; bytes: number };
type Drill = {
  id: number;
  startedAt: number;
  finishedAt: number | null;
  state: "running" | "passed" | "differs" | "failed";
  error: string | null;
  buckets: { id: number; name: string; found: Counts; indexed: Counts; match: boolean; error?: string }[];
};
type Settings = { nightly: boolean; hour: number; keep: number; storeIn: number | null };
type Data = { settings: Settings; timeZone: string; nextRun: number | null; storagePath: string; storage: { id: number; name: string }[]; backups: Backup[]; drill: Drill | null };

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hourLabel = (h: number) => formatTime(new Date(2026, 0, 1, h).getTime());

// The worker looks every few seconds, so a run that is due starts almost at once.
const nextLabel = (at: number, timeZone: string) => (at <= Date.now() + 60_000 ? "in the next minute" : formatWhen(at, { timeZone, style: "sentence" }));

function DrillResult({ drill }: { drill: Drill }) {
  if (drill.state === "running") {
    return (
      <p className="mt-3 flex items-center gap-2 text-ink" role="status">
        <Spinner size={16} label="Drill running" />
        Listing everything in your storage into a scratch copy. Your real setup isn&apos;t touched.
      </p>
    );
  }
  const total = drill.buckets.reduce((a, b) => a + b.found.files, 0);
  const secs = drill.finishedAt ? Math.max(1, Math.round((drill.finishedAt - drill.startedAt) / 1000)) : 0;
  const took = secs >= 90 ? `${Math.round(secs / 60)} min` : `${secs} s`;
  const tone = drill.state === "passed" ? "ok" : drill.state === "differs" ? "warn" : "bad";
  const title = drill.state === "passed" ? "Passed" : drill.state === "differs" ? "Counts differ" : "Couldn't finish";
  return (
    <div className="mt-3">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <StatusDot tone={tone} label={title} />
        <span className="text-small text-muted">
          {formatWhen(drill.finishedAt ?? drill.startedAt)} · {total.toLocaleString("en-GB")} files found in {took}
        </span>
      </p>
      {drill.state === "differs" && (
        <p className="mt-2 text-small text-muted">Storage has changed since the last scan, or the index missed something. A fresh scan from Settings › Storage brings the index up to date.</p>
      )}
      {drill.error && <p className="mt-2 text-small text-bad">{drill.error}</p>}
      <ul className="mt-3">
        {drill.buckets.map((b) => (
          <li key={b.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 border-t border-line py-2.5 text-small">
            <span className="min-w-0">
              <span className="block ellipsis font-semibold text-ink">{b.name}</span>
              <span className="block text-muted tnum">
                In storage {b.found.files.toLocaleString("en-GB")} files, {b.found.folders.toLocaleString("en-GB")} folders, {formatBytes(b.found.bytes)}
              </span>
              <span className="block text-muted tnum">
                In Drey&apos;s index {b.indexed.files.toLocaleString("en-GB")} files, {b.indexed.folders.toLocaleString("en-GB")} folders, {formatBytes(b.indexed.bytes)}
              </span>
              {b.error && <span className="block text-bad">{b.error}</span>}
            </span>
            <Badge tone={b.error ? "bad" : b.match ? "ok" : "warn"} icon={b.error ? "error" : b.match ? "ok" : "warning"}>
              {b.error ? "Failed" : b.match ? "Match" : "Differs"}
            </Badge>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function SafetyPage() {
  const [data, setData] = useState<Data | null>(null);
  const [form, setForm] = useState<Settings | null>(null);
  const [keep, setKeep] = useState("");
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState<{ message: string; retry: () => void } | null>(null);
  const [busy, setBusy] = useState<"save" | "backup" | "drill" | null>(null);
  const poll = useRef<ReturnType<typeof setTimeout> | null>(null);
  useScrollToHash(!!data && !!form);

  function apply(d: Data) {
    setData(d);
    setForm(d.settings);
    setKeep(String(d.settings.keep));
    if (poll.current) clearTimeout(poll.current);
    if (d.drill?.state === "running") poll.current = setTimeout(() => void refresh(), 2000);
  }

  const [retrying, setRetrying] = useState(false);

  async function refresh() {
    try {
      apply(await api<Data>("/safety"));
      setLoadError("");
    } catch (e) {
      setLoadError(errorText(e));
    }
  }

  useEffect(() => {
    void refresh();
    return () => {
      if (poll.current) clearTimeout(poll.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function run(kind: "save" | "backup" | "drill", fn: () => Promise<Data | { drill: Drill }>, ok: string) {
    setBusy(kind);
    setError(null);
    try {
      const r = await fn();
      if ("settings" in r) apply(r);
      else await refresh();
      toast.ok(ok);
    } catch (e) {
      setError({ message: errorText(e), retry: () => void run(kind, fn, ok) });
    } finally {
      setBusy(null);
    }
  }

  const keepError = keep && !(Number.isInteger(Number(keep)) && Number(keep) >= 1 && Number(keep) <= 365) ? "Keep between 1 and 365 backups." : "";
  const dirty = !!(data && form && (form.nightly !== data.settings.nightly || form.hour !== data.settings.hour || form.storeIn !== data.settings.storeIn || Number(keep) !== data.settings.keep));

  const header = <PageHeader title="Safety net" description="Your files live in your storage. This keeps Drey's own records safe too: settings, shares, people and the index." />;

  if (!data || !form) {
    return (
      <>
        {header}
        {loadError ? (
          <Banner tone="bad" title="Couldn't load backups" action={<Button size="sm" type="button" icon="refresh" loading={retrying} onClick={() => (setRetrying(true), void refresh().finally(() => setRetrying(false)))}>Try again</Button>}>
            {loadError}
          </Banner>
        ) : (
          <SafetySkeleton label="Loading backups" />
        )}
      </>
    );
  }

  const latest = data.backups[0];
  const zone = zoneLabel(data.timeZone);
  const when = (ms: number) => formatWhen(ms, { timeZone: data.timeZone });
  const next = data.nextRun && !dirty ? nextLabel(data.nextRun, data.timeZone) : null;
  const storeName = (id: number | null) => data.storage.find((s) => s.id === id)?.name;

  return (
    <>
      {header}
      <div className="flex flex-col gap-4">
        {error && (
          <Banner tone="bad" title="That didn't work" action={<Button size="sm" type="button" onClick={error.retry}>Try again</Button>} onDismiss={() => setError(null)}>
            {error.message}
          </Banner>
        )}

        <Card as="section" padding="md">
          <CardHeader
            title="Backups of Drey itself"
            description={`A full copy of Drey's database, kept in its data folder on this machine. Times are in ${zone}.`}
            actions={
              <Button type="button" size="sm" icon="backup" loading={busy === "backup"} onClick={() => run("backup", () => api("/safety/backups", { body: {} }), "Backup made")}>
                {busy === "backup" ? "Backing up" : "Back up now"}
              </Button>
            }
          />
          <form
            className="mt-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (keepError) return;
              void run("save", () => api("/safety", { method: "PATCH", body: { nightly: form.nightly, hour: form.hour, keep: Number(keep), storeIn: form.storeIn } }), "Backup settings saved");
            }}
          >
            <Switch
              className="py-3.5"
              checked={form.nightly}
              onCheckedChange={(v) => setForm({ ...form, nightly: v })}
              label="Nightly backup"
              description={
                form.nightly ? (
                  <>
                    Every night at {hourLabel(form.hour)}.{next ? ` The next one runs ${next}.` : ""} The time zone is set in <Link href="/settings">General settings</Link>.
                  </>
                ) : (
                  "Off. Only the backups you make by hand."
                )
              }
            />
            <div className="grid gap-4 border-t border-line py-3.5 sm:grid-cols-3">
              <Field label="Time">
                <Select block value={form.hour} disabled={!form.nightly} onChange={(e) => setForm({ ...form, hour: Number(e.target.value) })}>
                  {HOURS.map((h) => (
                    <option key={h} value={h}>
                      {hourLabel(h)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Keep the last" error={keepError}>
                <Input inputMode="numeric" value={keep} onChange={(e) => setKeep(e.target.value)} end={<span className="text-small text-muted">backups</span>} />
              </Field>
              <Field label="Also keep a copy in" hint={form.storeIn ? `Under ${data.storagePath}` : "Recommended, in case this machine is lost."}>
                <Select block value={form.storeIn ?? ""} onChange={(e) => setForm({ ...form, storeIn: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">Only on this machine</option>
                  {data.storage.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            {dirty && (
              <div className="flex justify-end gap-3 border-t border-line pt-3.5 motion-safe:animate-rise-in max-sm:flex-col-reverse">
                <Button type="button" variant="ghost" onClick={() => (setForm(data.settings), setKeep(String(data.settings.keep)))}>
                  Undo changes
                </Button>
                <Button type="submit" icon="check" loading={busy === "save"}>
                  Save backup settings
                </Button>
              </div>
            )}
          </form>

          {data.backups.length === 0 ? (
            <p className="mt-2 rounded-md bg-sunken px-4 py-3 text-small text-muted">No backups yet. {data.settings.nightly && data.nextRun ? `The first one runs ${nextLabel(data.nextRun, data.timeZone)}, or make one now.` : "Make one now."}</p>
          ) : (
            <ul className="mt-2" aria-label="Backups">
              {data.backups.map((b) => (
                <li key={b.file} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line py-3">
                  <span className="min-w-0 flex-1 basis-60">
                    <span className="block font-semibold text-ink">{when(b.createdAt)}</span>
                    <span className="block text-small text-muted tnum">
                      {formatBytes(b.size)} · {b.reason === "scheduled" ? "Nightly" : "Made by hand"}
                      {b.stored ? ` · copy in ${storeName(b.stored.bucketId) ?? "storage"}` : ""}
                    </span>
                    {b.storeError && (
                      <span className="block text-small text-bad">
                        The copy in storage failed: {b.storeError} Check the storage in Settings › Storage, then back up again.
                      </span>
                    )}
                  </span>
                  {b === latest && <Badge tone="ok" icon="ok">Latest</Badge>}
                  <Button size="sm" variant="ghost" icon="download" href={`/api/v1/safety/backups/${encodeURIComponent(b.file)}`} download aria-label={`Download the backup from ${when(b.createdAt)}`}>
                    Download
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card as="section" padding="md">
          <CardHeader title="Restore from a backup" />
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-body text-ink marker:text-muted">
            <li>Download the backup you want, or take it from {data.storagePath} in your storage.</li>
            <li>Stop Drey.</li>
            <li>
              In Drey&apos;s data folder, rename <span className="font-mono text-small">drey.db</span> to keep it, and delete <span className="font-mono text-small">drey.db-wal</span> and{" "}
              <span className="font-mono text-small">drey.db-shm</span> if they&apos;re there.
            </li>
            <li>
              Put the backup in its place, named <span className="font-mono text-small">drey.db</span>.
            </li>
            <li>
              Start Drey. Keep the same <span className="font-mono text-small">secret.key</span> file or <span className="font-mono text-small">DREY_SECRET</span>: the storage sign-in details in the backup are locked with it.
            </li>
          </ol>
          <p className="mt-3 text-small text-muted">Files changed after the backup show up on the next scan; nothing in your storage is touched by a restore.</p>
        </Card>

        <Card as="section" padding="md">
          <CardHeader
            title="Rebuild drill"
            description="Practise rebuilding Drey from your storage alone. Drey lists everything into a scratch database and compares the counts with its index, without touching your real setup."
          />
          {data.drill ? <DrillResult drill={data.drill} /> : <p className="mt-3 text-small text-muted">No drill yet. One takes about as long as a full scan.</p>}
          <div className="mt-4 flex justify-end max-sm:block">
            <Button
              type="button"
              variant="primary"
              icon="sync"
              className="max-sm:w-full"
              loading={busy === "drill" || data.drill?.state === "running"}
              onClick={() => run("drill", () => api("/safety/drill", { body: {} }), "Drill started")}
            >
              {data.drill?.state === "running" ? "Drill running" : "Run a drill now"}
            </Button>
          </div>
        </Card>

        <PendingMovesSummary />
      </div>
    </>
  );
}
