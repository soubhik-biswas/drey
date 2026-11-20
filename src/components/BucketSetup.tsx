"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";

type Region = { id: string; name: string };
export type Check = { id: string; label: string; status: "pass" | "fail" | "warn"; detail: string; fix?: "cors" | "versioning" };

export function BucketConnectForm({ onConnected }: { onConnected: (bucket: { id: number; name: string }) => void }) {
  const [regions, setRegions] = useState<Region[]>([]);
  const [form, setForm] = useState({ auth: "key", name: "", region: "us-east-1", accessKeyId: "", secretAccessKey: "" });
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ regions: Region[] }>("/regions").then((r) => setRegions(r.regions));
  }, []);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  async function test() {
    setBusy(true);
    setStatus(null);
    try {
      const r = await api<{ ok: boolean; error?: string; sample?: number; more?: boolean }>("/buckets/test", { body: form });
      setStatus(
        r.ok
          ? { kind: "ok", text: `Connected to ${form.name}. Found ${r.more ? `more than ${r.sample?.toLocaleString()}` : r.sample?.toLocaleString()} objects.` }
          : { kind: "error", text: r.error ?? "Couldn't connect." },
      );
    } catch (err) {
      setStatus({ kind: "error", text: errorText(err) });
    } finally {
      setBusy(false);
    }
  }

  async function connect(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatus(null);
    try {
      const r = await api<{ bucket: { id: number; name: string } }>("/buckets", { body: form });
      onConnected(r.bucket);
    } catch (err) {
      setStatus({ kind: "error", text: errorText(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={connect} className="stack">
      <fieldset>
        <legend>How should Drey sign in to AWS?</legend>
        <label>
          <input type="radio" name="auth" value="key" checked={form.auth === "key"} onChange={set("auth")} /> Access key (an IAM user's key ID and secret)
        </label>
        <br />
        <label>
          <input type="radio" name="auth" value="role" checked={form.auth === "role"} onChange={set("auth")} /> Instance role (when Drey runs on EC2 or ECS)
        </label>
      </fieldset>
      <label className="field">
        Bucket name
        <input className="mono" required value={form.name} onChange={set("name")} autoCapitalize="off" spellCheck={false} />
      </label>
      <label className="field">
        Region
        <select value={form.region} onChange={set("region")}>
          {regions.map((r) => (
            <option key={r.id} value={r.id}>
              {r.id} · {r.name}
            </option>
          ))}
        </select>
      </label>
      {form.auth === "key" && (
        <>
          <label className="field">
            Access key ID
            <input className="mono" required value={form.accessKeyId} onChange={set("accessKeyId")} autoComplete="off" spellCheck={false} />
          </label>
          <label className="field">
            Secret access key
            <input type="password" required value={form.secretAccessKey} onChange={set("secretAccessKey")} autoComplete="off" />
          </label>
          <p className="muted">Stored encrypted on this server. See docs/iam-policy.md for the smallest IAM policy Drey needs.</p>
        </>
      )}
      {status && (
        <p role="status" className={status.kind === "ok" ? "ok" : "error"}>
          {status.text}
        </p>
      )}
      <div className="row">
        <button type="button" onClick={test} disabled={busy || !form.name}>
          Test connection
        </button>
        <button type="submit" disabled={busy}>
          Connect and continue
        </button>
      </div>
    </form>
  );
}

export function BucketChecks({ bucketId, bucketName, onReady }: { bucketId: number; bucketName: string; onReady?: () => void }) {
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [rule, setRule] = useState<unknown>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(path = "checks") {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ checks: Check[]; ready: boolean; corsRule: unknown }>(`/buckets/${bucketId}/${path}`, { body: {} });
      setChecks(r.checks);
      setReady(r.ready);
      setRule(r.corsRule);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bucketId]);

  const failing = checks?.filter((c) => c.status === "fail").length ?? 0;
  return (
    <div className="stack">
      <h2>{checks ? (failing ? `${failing === 1 ? "One thing" : `${failing} things`} to fix before you start` : "The bucket is ready") : "Checking the bucket…"}</h2>
      <p className="muted mono">{bucketName}</p>
      {error && <p className="error">{error}</p>}
      <ul>
        {checks?.map((c) => (
          <li key={c.id} className={c.status === "pass" ? "ok" : c.status === "fail" ? "error" : "warn"}>
            <strong>
              {c.status === "pass" ? "✓" : c.status === "fail" ? "✗" : "!"} {c.label}
            </strong>{" "}
            <span className="muted">{c.detail}</span>
            {c.fix === "cors" && (
              <div className="stack">
                <div>
                  <button type="button" disabled={busy} onClick={() => run("cors")}>
                    Set it for me
                  </button>
                </div>
                <pre className="text mono">{JSON.stringify([rule], null, 2)}</pre>
              </div>
            )}
            {c.fix === "versioning" && (
              <div>
                <button type="button" disabled={busy} onClick={() => run("versioning")}>
                  Turn on versioning
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="row">
        <button type="button" disabled={busy} onClick={() => run()}>
          Check again
        </button>
        {onReady && (
          <button type="button" disabled={!ready || busy} onClick={onReady}>
            Continue
          </button>
        )}
      </div>
    </div>
  );
}

type ScanInfo = {
  bucket: { scan: { state: string; listed: number; total: number | null; current: string | null; error: string | null } };
  running: boolean;
  counts: Record<string, number>;
};

export function IndexProgress({ bucketId, start }: { bucketId: number; start: boolean }) {
  const [info, setInfo] = useState<ScanInfo | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const r = await api<ScanInfo>(`/buckets/${bucketId}/scan`);
        if (stop) return;
        setInfo(r);
        if (r.running || r.bucket.scan.state === "running") timer = setTimeout(poll, 1500);
      } catch (err) {
        setError(errorText(err));
      }
    };
    (start ? api(`/buckets/${bucketId}/scan`, { body: {} }) : Promise.resolve()).then(poll, (err) => setError(errorText(err)));
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [bucketId, start]);

  if (error) return <p className="error">{error}</p>;
  if (!info) return <p>Starting…</p>;
  const s = info.bucket.scan;
  const pct = s.total ? Math.min(100, Math.round((s.listed / s.total) * 100)) : null;
  const c = info.counts;
  const other = Object.entries(c)
    .filter(([k]) => !["folders", "image", "video"].includes(k))
    .reduce((a, [, n]) => a + n, 0);
  return (
    <div className="stack">
      <p>
        <strong>
          {s.state === "running" ? `${s.listed.toLocaleString()}${s.total ? ` of ${s.total.toLocaleString()}` : ""} objects listed` : s.state === "error" ? "The index stopped" : `${s.listed.toLocaleString()} objects indexed`}
        </strong>
        {pct !== null && s.state === "running" && <span className="muted"> · {pct}%</span>}
      </p>
      {s.state === "running" && <progress max={s.total ?? undefined} value={s.listed} aria-label="Indexing progress" />}
      {s.current && <p className="mono muted">{s.current}</p>}
      {s.error && <p className="error">{s.error}</p>}
      <p>
        Folders {c.folders?.toLocaleString() ?? 0} · Photos {c.image?.toLocaleString() ?? 0} · Videos {c.video?.toLocaleString() ?? 0} · Other files {other.toLocaleString()}
      </p>
      <p className="muted">Thumbnails and video posters are made in the background after listing. It's safe to close this tab.</p>
    </div>
  );
}
