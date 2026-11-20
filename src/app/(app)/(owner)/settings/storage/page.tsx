"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatBytes, formatDateTime, folderHref } from "@/client/format";
import { BucketChecks, IndexProgress } from "@/components/BucketSetup";
import { SettingsNav } from "../SettingsNav";

type Bucket = {
  id: number;
  name: string;
  region: string;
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

function BucketCard({ b, reload }: { b: Bucket; reload: () => void }) {
  const [panel, setPanel] = useState<null | "checks" | "scan" | "keys" | "remove">(null);
  const [rebuild, setRebuild] = useState(false);
  const [form, setForm] = useState({ region: b.region, auth: b.auth, accessKeyId: "", secretAccessKey: "" });
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");

  async function run(fn: () => Promise<unknown>) {
    setError("");
    try {
      await fn();
      reload();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <section className="panel">
      <h2 className="mono" style={{ margin: 0 }}>
        <Link href={folderHref(b.name, "")}>{b.name}</Link>
      </h2>
      <p>
        {b.reachable ? (
          <span className="ok">Connected</span>
        ) : (
          <span className="error">
            {b.lastErrorCode ?? "Unreachable"} since {formatDateTime(b.lastErrorAt)}: {b.lastError}
          </span>
        )}{" "}
        · {b.region} · {b.auth === "key" ? `Access key ${b.accessKeyHint}` : "Instance role"}
      </p>
      <p>
        {b.objects.toLocaleString()} objects · {formatBytes(b.bytes)} · Versioning {b.versioning ?? "unknown"} · CORS {b.corsOk === null ? "not checked" : b.corsOk ? "set" : "missing"} · Encryption {b.encryption ?? "not checked"}
      </p>
      <p className="muted">
        {b.reachable ? "Last scan" : "Last good scan"}:{" "}
        {b.scan.state === "running" ? `running, ${b.scan.listed.toLocaleString()} listed` : (b.reachable ? b.scan.finishedAt : b.lastGoodScanAt) ? formatDateTime(b.reachable ? b.scan.finishedAt : b.lastGoodScanAt) : "never"}
        {b.scanAdded ? ` · ${b.scanAdded} new` : ""}
        {b.scanRemoved ? ` · ${b.scanRemoved} gone` : ""}
        {b.lastRebuildAt ? ` · last full rebuild ${formatDateTime(b.lastRebuildAt)}` : ""}
        {b.scan.error && <span className="error"> · {b.scan.error}</span>}
      </p>
      <label>
        Scans{" "}
        <select
          value={b.scanEveryMin ?? ""}
          onChange={(e) => run(() => api(`/buckets/${b.id}/scan-interval`, { method: "PATCH", body: { minutes: e.target.value ? Number(e.target.value) : null } }))}
        >
          <option value="">Server default (DREY_SCAN_EVERY_HOURS)</option>
          <option value="15">Every 15 min</option>
          <option value="60">Every hour</option>
          <option value="360">Every 6 hours</option>
          <option value="1440">Once a day</option>
          <option value="10080">Once a week</option>
        </select>
      </label>
      <div className="row">
        <button type="button" onClick={() => setPanel(panel === "checks" ? null : "checks")}>
          Check bucket
        </button>
        <button type="button" onClick={() => (setRebuild(false), setPanel("scan"))}>
          Scan now
        </button>
        <button type="button" onClick={() => (setRebuild(true), setPanel("scan"))}>
          Rebuild index
        </button>
        <button type="button" onClick={() => setPanel(panel === "keys" ? null : "keys")}>
          {b.reachable ? "Edit access" : "Update access key"}
        </button>
        <button type="button" onClick={() => setPanel(panel === "remove" ? null : "remove")}>
          Disconnect…
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {panel === "checks" && <BucketChecks bucketId={b.id} bucketName={b.name} />}
      {panel === "scan" && <ScanPanel bucketId={b.id} rebuild={rebuild} />}
      {panel === "keys" && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => api(`/buckets/${b.id}`, { method: "PATCH", body: form }).then(() => setPanel(null)));
          }}
        >
          <label className="field">
            Region <input className="mono" value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value })} />
          </label>
          <label>
            <input type="radio" checked={form.auth === "key"} onChange={() => setForm({ ...form, auth: "key" })} /> Access key
          </label>
          <label>
            <input type="radio" checked={form.auth === "role"} onChange={() => setForm({ ...form, auth: "role" })} /> Instance role
          </label>
          {form.auth === "key" && (
            <>
              <label className="field">
                Access key ID <input className="mono" required value={form.accessKeyId} onChange={(e) => setForm({ ...form, accessKeyId: e.target.value })} />
              </label>
              <label className="field">
                Secret access key <input type="password" required value={form.secretAccessKey} onChange={(e) => setForm({ ...form, secretAccessKey: e.target.value })} />
              </label>
            </>
          )}
          <div>
            <button type="submit">Test and save</button>
          </div>
        </form>
      )}
      {panel === "remove" && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => api(`/buckets/${b.id}`, { method: "DELETE", body: { confirm } }));
          }}
        >
          <p>Disconnecting removes the index and every share on this bucket. Nothing in S3 is touched. Type the bucket name to confirm.</p>
          <input className="mono" value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-label="Bucket name" />
          <div>
            <button type="submit" disabled={confirm !== b.name}>
              Disconnect {b.name}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

function ScanPanel({ bucketId, rebuild }: { bucketId: number; rebuild: boolean }) {
  const [started, setStarted] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    api(`/buckets/${bucketId}/scan`, { body: { rebuild } }).then(() => setStarted(true), (e) => setError(errorText(e)));
  }, [bucketId, rebuild]);
  if (error) return <p className="error">{error}</p>;
  return started ? <IndexProgress bucketId={bucketId} start={false} /> : <p>Starting…</p>;
}

export default function StoragePage() {
  const [buckets, setBuckets] = useState<Bucket[] | null>(null);
  const [info, setInfo] = useState<any>(null);
  const [error, setError] = useState("");
  const load = () => {
    api<{ buckets: Bucket[] }>("/buckets").then((r) => setBuckets(r.buckets), (e) => setError(errorText(e)));
    api("/settings").then(setInfo, () => {});
  };
  useEffect(() => {
    load();
  }, []);
  return (
    <>
      <h1>Storage</h1>
      <SettingsNav />
      <p className="muted">The database only indexes your buckets. Rebuild the index any time; files in S3 are never changed by a scan.</p>
      {error && <p className="error">{error}</p>}
      {buckets?.map((b) => (
        <BucketCard key={b.id} b={b} reload={load} />
      ))}
      <Link href="/settings/storage/connect">+ Connect a bucket</Link>
      {info && (
        <section className="panel">
          <h2>Index</h2>
          <p>
            The index is Drey's copy of your bucket listings, kept in SQLite on this server. Rebuilding reads a bucket again from scratch. Shares, guests and activity are kept.
          </p>
          <p>
            {info.index.objects.toLocaleString()} objects
            {info.index.lastRebuild ? ` · last full rebuild ${formatDateTime(info.index.lastRebuild)}` : ""} · thumbnails use {formatBytes(info.environment.thumbnailBytes)} on this server
          </p>
          <button
            type="button"
            onClick={() =>
              api("/thumbnails/clear", { body: {} }).then(
                () => load(),
                (e) => setError(errorText(e)),
              )
            }
          >
            Clear thumbnails
          </button>{" "}
          <span className="muted">They're made again in the background.</span>
        </section>
      )}
      <p className="muted">Disconnecting a bucket removes it from Drey only. Nothing in S3 is touched.</p>
    </>
  );
}
