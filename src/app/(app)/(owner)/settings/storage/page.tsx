"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { RetryButton } from "@/components/settings/RetryButton";
import { formatBytes, formatWhen, folderHref } from "@/client/format";
import { BucketChecks, IndexProgress } from "@/components/BucketSetup";
import { Badge, Banner, Button, Card, CardHeader, EmptyState, Fab, Field, InlinePanel, Input, PageHeader, RadioGroup, Select, Spinner, toast, type DotTone } from "@/components/ui";
import { StorageSkeleton } from "./loading";
import { CheckRow, Stat, TileIcon } from "@/components/settings/parts";
import { parseR2Address, r2Address, whereStored, type Provider } from "@/lib/r2";

type Bucket = {
  id: number;
  name: string;
  region: string;
  provider: Provider;
  endpoint: string | null;
  auth: string;
  accessKeyHint: string | null;
  reachable: boolean;
  lastError: string | null;
  versioning: string | null;
  corsOk: boolean | null;
  encryption: string | null;
  scan: { state: string; listed: number; finishedAt: number | null; error: string | null };
  objects: number;
  bytes: number;
  lastErrorCode: string | null;
  lastErrorAt: number | null;
  lastGoodScanAt: number | null;
  lastRebuildAt: number | null;
  scanEveryMin: number | null;
  scanAdded: number | null;
  scanRemoved: number | null;
};

type Panel = null | "checks" | "scan" | "rebuild" | "keys" | "remove";
type Check = { tone: DotTone; state: string; title: string; note?: string; hover?: string };

function versionsCheck(v: string | null, provider: Provider): Check {
  if (provider === "r2") return { tone: "warn", state: "Not offered", title: "Keep deleted files isn't offered on R2", note: "A deleted file is gone for good." };
  if (v === "Enabled") return { tone: "ok", state: "On", title: "Keep deleted files", note: "Deleted and replaced files can be brought back." };
  if (v == null) return { tone: "idle", state: "Not checked", title: "Keep deleted files: not checked" };
  if (v === "unknown") return { tone: "idle", state: "Unknown", title: "Keep deleted files: couldn't check", note: "Run Check storage to try again." };
  const paused = v === "Suspended";
  return { tone: "warn", state: paused ? "Paused" : "Off", title: paused ? "Keep deleted files is paused" : "Keep deleted files is off", note: "Deleted and replaced files can't be brought back." };
}

function encryptionCheck(e: string | null, provider: Provider): Check {
  if (e == null) return { tone: "idle", state: "Not checked", title: "Encryption not checked" };
  if (e === "unknown") return { tone: "idle", state: "Unknown", title: "Couldn't read encryption", note: "Run Check storage to try again." };
  if (e === "none") return { tone: "warn", state: "Off", title: "Not encrypted by default", note: "Turn on default encryption for this storage in the AWS console." };
  return { tone: "ok", state: "On", title: "Files are encrypted at rest", note: `${provider === "r2" ? "Cloudflare" : "Amazon"} encrypts everything on disk.`, hover: e };
}

function BucketCard({ b, reload, onNavChange, timeZone }: { b: Bucket; reload: () => void; onNavChange: () => void; timeZone?: string }) {
  const [panel, setPanel] = useState<Panel>(null);
  const [rebuild, setRebuild] = useState(false);
  const [scanRun, setScanRun] = useState(0);
  const [form, setForm] = useState({
    provider: b.provider,
    region: b.provider === "aws" ? b.region : "",
    auth: b.auth,
    address: b.endpoint ? r2Address(b.endpoint, b.name) : "",
    accessKeyId: "",
    secretAccessKey: "",
  });
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);

  async function run(fn: () => Promise<unknown>) {
    setError("");
    setBusy(true);
    try {
      await fn();
      reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const toggle = (p: Panel) => {
    setError("");
    setScanning(false);
    setPanel(panel === p ? null : p);
  };
  const lastScanAt = b.reachable ? b.scan.finishedAt : b.lastGoodScanAt;
  const running = b.scan.state === "running";
  const scanBusy = running || scanning;
  const versions = versionsCheck(b.versioning, b.provider);
  const encryption = encryptionCheck(b.encryption, b.provider);
  const moving = form.provider !== b.provider;
  const r2Form = form.provider === "r2";
  const canTurnOnVersions = versions.tone === "warn" && b.provider === "aws";
  const startScan = (full: boolean) => (setError(""), setRebuild(full), setScanning(true), setScanRun((n) => n + 1), setPanel("scan"));
  const tz = { timeZone };

  return (
    <Card as="section" padding="md" aria-labelledby={`bucket-${b.id}`}>
      <div className="flex items-start gap-3">
        <TileIcon icon="drive" tone="link" />
        <div className="min-w-0 flex-1">
          <h2 id={`bucket-${b.id}`} className="text-body-lg font-semibold">
            <Link href={folderHref(b.name, "")} className="font-mono [overflow-wrap:anywhere] text-ink no-underline hover:underline">
              {b.name}
            </Link>
          </h2>
          <p className="text-small text-muted tnum">
            {whereStored(b.region)} · {formatBytes(b.bytes)} · {b.objects.toLocaleString("en-GB")} files
          </p>
        </div>
        {b.reachable ? <Badge tone="ok" icon="ok">Connected</Badge> : <Badge tone="bad" icon="error">Can't reach</Badge>}
      </div>

      {!b.reachable && (
        <Banner
          tone="bad"
          className="mt-4"
          title={b.lastErrorAt ? `Can't reach this storage since ${formatWhen(b.lastErrorAt, { ...tz, style: "sentence" })}` : "Can't reach this storage"}
          action={
            panel !== "keys" && (
              <Button size="sm" type="button" icon="key-lock" onClick={() => toggle("keys")}>
                Update sign-in details
              </Button>
            )
          }
        >
          {b.lastError}
          {b.lastErrorCode && <span className="mt-1 block font-mono text-caption text-muted">{b.lastErrorCode}</span>}
        </Banner>
      )}

      <ul className="mt-4">
        <CheckRow
          tone={b.reachable ? "ok" : "bad"}
          state={b.reachable ? "Connected" : "Not reachable"}
          title={b.auth === "key" ? "Signs in with an access ID" : "Signs in with the server's instance role"}
          note={b.auth === "key" && b.accessKeyHint ? <span className="font-mono">{b.accessKeyHint}</span> : undefined}
        />
        <CheckRow tone={versions.tone} state={versions.state} title={versions.title} note={versions.note}>
          {canTurnOnVersions && (
            <Button size="sm" type="button" icon="versions" loading={busy} onClick={() => void run(() => api(`/buckets/${b.id}/versioning`, { body: {} }).then(() => toast.ok("Deleted files are kept from now on.")))}>
              Turn on
            </Button>
          )}
        </CheckRow>
        <CheckRow
          tone={b.corsOk === null ? "idle" : b.corsOk ? "ok" : "warn"}
          state={b.corsOk === null ? "Not checked" : b.corsOk ? "Set" : "Missing"}
          title={b.corsOk === null ? "Browser uploads not checked" : b.corsOk ? "Browsers upload straight to storage" : "Browsers can't upload straight to storage"}
          note={b.corsOk === false ? "Run the storage check to set this up." : undefined}
        >
          {b.corsOk === false && panel !== "checks" && (
            <Button size="sm" type="button" onClick={() => toggle("checks")}>
              Check storage
            </Button>
          )}
        </CheckRow>
        <CheckRow tone={encryption.tone} state={encryption.state} title={<span title={encryption.hover}>{encryption.title}</span>} note={encryption.note} />
        <CheckRow
          tone={b.scan.error ? "bad" : running ? "busy" : lastScanAt ? "ok" : "idle"}
          state={b.scan.error ? "Scan failed" : running ? "Scanning" : lastScanAt ? "Scanned" : "Never scanned"}
          title={running ? `Scanning, ${b.scan.listed.toLocaleString("en-GB")} listed` : `${b.reachable ? "Last scan" : "Last good scan"}: ${lastScanAt ? formatWhen(lastScanAt, tz) : "never"}`}
          note={
            <>
              {[b.scanAdded ? `${b.scanAdded} new` : "", b.scanRemoved ? `${b.scanRemoved} gone` : "", b.lastRebuildAt ? `last full rebuild ${formatWhen(b.lastRebuildAt, { ...tz, style: "sentence" })}` : ""].filter(Boolean).join(" · ")}
              {b.scan.error && <span className="block text-bad">{b.scan.error}</span>}
            </>
          }
        >
          {running && <Spinner size={16} label="Scanning" />}
        </CheckRow>
      </ul>

      <div className="mt-4 flex flex-wrap items-end gap-x-4 gap-y-3 border-t border-line pt-4">
        <Field label="Scan for changes" hint="The server default is set with DREY_SCAN_EVERY_HOURS." className="min-w-0 basis-80 max-sm:basis-full">
          <Select
            block
            value={b.scanEveryMin ?? ""}
            disabled={busy}
            onChange={(e) => void run(() => api(`/buckets/${b.id}/scan-interval`, { method: "PATCH", body: { minutes: e.target.value ? Number(e.target.value) : null } }))}
          >
            <option value="">Server default</option>
            <option value="15">Every 15 min</option>
            <option value="60">Every hour</option>
            <option value="360">Every 6 hours</option>
            <option value="1440">Once a day</option>
            <option value="10080">Once a week</option>
          </Select>
        </Field>
      </div>

      <div className="mt-4 flex flex-wrap gap-2 max-sm:grid max-sm:grid-cols-2">
        <Button type="button" size="sm" icon="shield-check" aria-expanded={panel === "checks"} onClick={() => toggle("checks")}>
          Check storage
        </Button>
        <Button type="button" size="sm" icon="refresh" loading={scanBusy} onClick={() => startScan(false)}>
          {scanBusy ? "Scanning" : "Scan now"}
        </Button>
        <Button type="button" size="sm" icon="redo" aria-expanded={panel === "rebuild"} disabled={scanBusy} onClick={() => toggle("rebuild")}>
          Rebuild index
        </Button>
        {b.reachable && (
          <Button type="button" size="sm" icon="key-lock" aria-expanded={panel === "keys"} onClick={() => toggle("keys")}>
            Edit access
          </Button>
        )}
        <Button type="button" size="sm" variant="ghost" icon="link-off" aria-expanded={panel === "remove"} onClick={() => toggle("remove")}>
          Disconnect…
        </Button>
      </div>

      {error && (
        <Banner tone="bad" className="mt-4">
          {error}
        </Banner>
      )}

      {panel === "checks" && (
        <div className="mt-4 motion-safe:animate-rise-in">
          <BucketChecks bucketId={b.id} bucketName={b.name} />
        </div>
      )}
      {panel === "scan" && (
        <div className="mt-4 motion-safe:animate-rise-in">
          <ScanPanel key={scanRun} bucketId={b.id} rebuild={rebuild} onDone={() => (setScanning(false), reload())} onFailed={() => setScanning(false)} />
        </div>
      )}
      {panel === "rebuild" && (
        <InlinePanel
          className="mt-4"
          tone="info"
          icon="redo"
          title={`Rebuild the index for ${b.name}?`}
          description="Drey reads this storage again from scratch. Shares, guests and activity are kept, and nothing in your storage is changed."
          onClose={() => setPanel(null)}
          footer={
            <>
              <Button type="button" variant="ghost" onClick={() => setPanel(null)}>
                Not now
              </Button>
              <Button type="button" onClick={() => startScan(true)}>
                Rebuild index
              </Button>
            </>
          }
        />
      )}
      {panel === "keys" && (
        <form
          className="mt-4"
          onSubmit={(e) => {
            e.preventDefault();
            const keys = { accessKeyId: form.accessKeyId, secretAccessKey: form.secretAccessKey };
            let body: Record<string, unknown> = { provider: "aws", region: form.region, auth: form.auth, ...keys };
            if (r2Form) {
              const at = parseR2Address(form.address);
              if (!at) return setError("Paste the address under S3 API on the bucket's Settings page in Cloudflare.");
              body = { provider: "r2", endpoint: at.endpoint, name: at.name, ...keys };
            }
            void run(() =>
              api<{ moved?: boolean }>(`/buckets/${b.id}`, { method: "PATCH", body }).then((r) => {
                setPanel(null);
                toast.ok(r.moved ? "Moved. Drey is reading the new bucket now." : "Access saved.");
                onNavChange();
              }),
            );
          }}
        >
          <InlinePanel
            title={moving ? `Move ${b.name} to ${r2Form ? "Cloudflare R2" : "Amazon S3"}` : b.reachable ? "Edit access" : "Update sign-in details"}
            description={
              moving
                ? `Copy every file into a ${r2Form ? "Cloudflare R2" : "Amazon S3"} bucket named ${b.name} first. Drey then reads the new bucket and keeps your tags, albums, shares and stars.`
                : "Drey tests the new details before saving them."
            }
            onClose={() => setPanel(null)}
            footer={
              <>
                <Button type="button" variant="ghost" onClick={() => setPanel(null)}>
                  Cancel
                </Button>
                <Button type="submit" loading={busy}>
                  {busy ? "Testing" : moving ? "Test and move" : "Test and save"}
                </Button>
              </>
            }
          >
            <div className="flex flex-col gap-4">
              <RadioGroup<Provider>
                label="Files are kept in"
                orientation="horizontal"
                value={form.provider}
                onValueChange={(v) => setForm({ ...form, provider: v })}
                options={[
                  { value: "aws", label: "Amazon S3" },
                  { value: "r2", label: "Cloudflare R2" },
                ]}
              />
              {r2Form ? (
                <Field label="Bucket address" hint="In Cloudflare, open R2, then the bucket, then Settings. Copy the address under S3 API.">
                  <Input
                    inputClassName="font-mono"
                    required
                    inputMode="url"
                    placeholder={`https://…r2.cloudflarestorage.com/${b.name}`}
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    autoCapitalize="off"
                    spellCheck={false}
                  />
                </Field>
              ) : (
                <>
                  <Field label="Region">
                    <Input inputClassName="font-mono" required value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value })} />
                  </Field>
                  <RadioGroup
                    label="Sign in with"
                    orientation="horizontal"
                    value={form.auth}
                    onValueChange={(v) => setForm({ ...form, auth: v })}
                    options={[
                      { value: "key", label: "Access ID and secret" },
                      { value: "role", label: "The server's instance role" },
                    ]}
                  />
                </>
              )}
              {(r2Form || form.auth === "key") && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Access ID" hint={r2Form ? "From an R2 API token with Object Read & Write." : "Starts with AKIA or ASIA."}>
                    <Input inputClassName="font-mono" required value={form.accessKeyId} onChange={(e) => setForm({ ...form, accessKeyId: e.target.value })} autoComplete="off" />
                  </Field>
                  <Field label="Secret" hint={r2Form ? "Cloudflare shows it once, next to the access ID." : "AWS shows it once, next to the access ID."}>
                    <Input type="password" required value={form.secretAccessKey} onChange={(e) => setForm({ ...form, secretAccessKey: e.target.value })} autoComplete="new-password" />
                  </Field>
                </div>
              )}
            </div>
          </InlinePanel>
        </form>
      )}
      {panel === "remove" && (
        <form
          className="mt-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => api(`/buckets/${b.id}`, { method: "DELETE", body: { confirm } }).then(onNavChange));
          }}
        >
          <InlinePanel
            tone="bad"
            title={`Disconnect ${b.name}?`}
            description="Disconnecting removes the index and every share on this storage. Nothing in your storage is touched."
            onClose={() => setPanel(null)}
            footer={
              <>
                <Button type="button" variant="ghost" onClick={() => setPanel(null)}>
                  Keep it
                </Button>
                <Button type="submit" variant="danger" disabled={confirm !== b.name} loading={busy}>
                  Disconnect {b.name}
                </Button>
              </>
            }
          >
            <Field label="Type the storage name to confirm" hint={<span className="font-mono">{b.name}</span>}>
              <Input inputClassName="font-mono" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" spellCheck={false} />
            </Field>
          </InlinePanel>
        </form>
      )}
    </Card>
  );
}

function ScanPanel({ bucketId, rebuild, onDone, onFailed }: { bucketId: number; rebuild: boolean; onDone: () => void; onFailed: () => void }) {
  const [started, setStarted] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    api(`/buckets/${bucketId}/scan`, { body: { rebuild } }).then(() => setStarted(true), (e) => (setError(errorText(e)), onFailed()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bucketId, rebuild]);
  if (error) return <Banner tone="bad">{error}</Banner>;
  return started ? (
    <IndexProgress bucketId={bucketId} start={false} onDone={onDone} />
  ) : (
    <p role="status" className="flex items-center gap-2 text-small text-muted">
      <Spinner size={16} /> Starting…
    </p>
  );
}

export default function StoragePage() {
  const router = useRouter();
  const [buckets, setBuckets] = useState<Bucket[] | null>(null);
  const [info, setInfo] = useState<any>(null);
  const [error, setError] = useState("");
  const [clearing, setClearing] = useState(false);
  const load = () => {
    api("/settings").then(setInfo, () => {});
    return api<{ buckets: Bucket[] }>("/buckets").then(
      (r) => (setError(""), setBuckets(r.buckets)),
      (e) => setError(errorText(e)),
    );
  };
  useEffect(() => {
    void load();
  }, []);

  const clearThumbnails = () => {
    setClearing(true);
    api("/thumbnails/clear", { body: {} })
      .then(
        () => (toast.ok("Thumbnails cleared"), load()),
        (e) => toast.error(errorText(e), { action: { label: "Try again", onClick: clearThumbnails } }),
      )
      .finally(() => setClearing(false));
  };

  const empty = buckets !== null && buckets.length === 0;
  const total = buckets?.reduce((n, b) => n + b.bytes, 0) ?? 0;

  return (
    <>
      <PageHeader
        title="Storage"
        description={
          buckets?.length
            ? `${buckets.length} connected, ${formatBytes(total)} in all. Scans never change files in your storage.`
            : "The database only indexes your storage. Rebuild the index any time; files in your storage are never changed by a scan."
        }
        actions={
          !empty && (
            <Button variant="primary" icon="plus" href="/settings/storage/connect" className="max-md:hidden">
              Add storage
            </Button>
          )
        }
      />
      {!empty && <Fab icon="plus" label="Add storage" onClick={() => router.push("/settings/storage/connect")} />}

      {error && (
        <Banner
          tone="bad"
          className="mb-4"
          action={<RetryButton onRetry={load} />}
        >
          {error}
        </Banner>
      )}

      {buckets === null && !error && <StorageSkeleton label="Loading storage" />}

      {empty && (
        <EmptyState
          pose="carrying"
          title="No storage yet"
          description="Connect your Amazon S3 or Cloudflare R2 storage and Drey lists what's in it. Nothing in your storage is changed."
          drawKey="settings-storage"
          actions={
            <Button variant="primary" icon="plus" href="/settings/storage/connect">
              Add storage
            </Button>
          }
        />
      )}

      {buckets && buckets.length > 0 && (
        <div className="flex flex-col gap-4">
          {buckets.map((b) => (
            <BucketCard key={b.id} b={b} reload={load} onNavChange={() => router.refresh()} timeZone={info?.settings?.timeZone} />
          ))}
        </div>
      )}

      {info && (
        <Card as="section" padding="lg" className="mt-4">
          <CardHeader
            title="Index"
            description="The index is Drey's copy of your storage listings, kept in SQLite on this server. Rebuilding reads a storage again from scratch. Shares, guests and activity are kept."
          />
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Stat label="Files indexed" value={info.index.objects.toLocaleString("en-GB")} />
            <Stat label="Last full rebuild" value={<span className="text-body font-semibold">{info.index.lastRebuild ? formatWhen(info.index.lastRebuild, { timeZone: info.settings?.timeZone }) : "Never"}</span>} />
            <Stat label="Thumbnails on this server" value={formatBytes(info.environment.thumbnailBytes)} />
          </dl>
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-4 max-sm:flex-col max-sm:items-stretch">
            <p className="min-w-0 flex-1 text-small text-muted">Clearing frees that space. They're made again in the background.</p>
            <Button
              type="button"
              icon="broom"
              loading={clearing}
              onClick={clearThumbnails}
            >
              {clearing ? "Clearing" : "Clear thumbnails"}
            </Button>
          </div>
        </Card>
      )}

      <p className="mt-4 text-small text-muted">Disconnecting storage removes it from Drey only. Nothing in your storage is touched.</p>
    </>
  );
}
