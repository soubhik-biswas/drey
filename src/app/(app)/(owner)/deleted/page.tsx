"use client";

import { useEffect, useMemo, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatBytes, formatDate, formatDateTime } from "@/client/format";

type Item = { type: "deleted" | "version"; key: string; name: string; deletedAt: number; versionId: string; size: number | null; deletedBy: string | null; goneAt: number | null; group: string | null };
type Bucket = { id: number; name: string; versioning: string | null };
type Row = { id: string; items: Item[]; label: string; group: boolean };

const parentOf = (k: string) => k.slice(0, k.lastIndexOf("/") + 1);

export default function DeletedPage() {
  const [buckets, setBuckets] = useState<Bucket[]>([]);
  const [bucket, setBucket] = useState<number | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [next, setNext] = useState<{ keyMarker: string; versionIdMarker: string } | null>(null);
  const [versioning, setVersioning] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);

  const loadBuckets = () =>
    api<{ buckets: Bucket[] }>("/buckets").then((r) => {
      setBuckets(r.buckets);
      setBucket((b) => b ?? r.buckets[0]?.id ?? null);
    });

  useEffect(() => {
    void loadBuckets();
  }, []);

  async function load(more?: { keyMarker: string; versionIdMarker: string }) {
    if (!bucket) return;
    setLoading(true);
    setError("");
    try {
      const r = await api(`/deleted?${new URLSearchParams({ bucket: String(bucket), ...(more ?? {}) })}`);
      setVersioning(r.versioning);
      setItems((prev) => (more ? [...prev, ...r.items] : r.items));
      setNext(r.next);
      if (!more) setSelected(new Set());
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bucket]);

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

  const chosen = rows.filter((r) => selected.has(r.id)).flatMap((r) => r.items);

  async function run(path: "restore" | "purge", list: Item[]) {
    setError("");
    setNotice("");
    try {
      const r = await api(`/deleted/${path}`, { body: { bucket, items: list.map((i) => ({ key: i.key, versionId: i.versionId, type: i.type })) } });
      setNotice(path === "restore" ? `Restored ${r.restored.length} file(s).` : `Deleted ${r.removed} version(s) for good.`);
      setConfirmPurge(false);
      await load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  const current = buckets.find((b) => b.id === bucket);
  return (
    <>
      <h1>Recently deleted</h1>
      <p className="muted">Deleted files stay in the bucket as older versions until your lifecycle rule removes them. Restore puts the file back at the same path. If something new is there now, Drey keeps both.</p>
      {buckets.length > 1 && (
        <label>
          Bucket{" "}
          <select value={bucket ?? ""} onChange={(e) => setBucket(Number(e.target.value))}>
            {buckets.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {buckets
        .filter((b) => b.versioning !== "Enabled")
        .map((b) => (
          <div key={b.id} className="panel warn row">
            <span>{b.name} has versioning off, so files deleted there can't come back.</span>
            <button
              type="button"
              onClick={async () => {
                try {
                  await api(`/buckets/${b.id}/versioning`, { body: {} });
                  await loadBuckets();
                } catch (err) {
                  setError(errorText(err));
                }
              }}
            >
              Turn on versioning
            </button>
          </div>
        ))}
      {error && <p className="error">{error}</p>}
      {notice && <p className="ok">{notice}</p>}
      {chosen.length > 0 && (
        <div className="panel row">
          <button type="button" onClick={() => run("restore", chosen)}>
            Restore {chosen.length}
          </button>
          {confirmPurge ? (
            <>
              <span className="error">Every selected version will be gone for good.</span>
              <button type="button" onClick={() => run("purge", chosen)}>
                Delete {chosen.length} forever
              </button>
              <button type="button" onClick={() => setConfirmPurge(false)}>
                Keep
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirmPurge(true)}>
              Delete {chosen.length} forever…
            </button>
          )}
        </div>
      )}
      {versioning && current?.versioning === "Enabled" && !loading && !items.length && <p>Nothing deleted recently.</p>}
      {rows.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Select</th>
              <th>Name</th>
              <th>Was in</th>
              <th>Deleted by</th>
              <th>Deleted</th>
              <th>Gone for good</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const first = r.items[0];
              return (
                <tr key={r.id}>
                  <td>
                    <input
                      type="checkbox"
                      checked={selected.has(r.id)}
                      onChange={() => {
                        const s = new Set(selected);
                        if (s.has(r.id)) s.delete(r.id);
                        else s.add(r.id);
                        setSelected(s);
                      }}
                      aria-label={`Select ${r.label}`}
                    />
                  </td>
                  <td>
                    {r.group ? `📁 ${r.label}` : r.label}
                    {r.group && <span className="muted"> · {r.items.length} files</span>}
                    {first.type === "version" && <span className="muted"> · older version</span>}
                    {!r.group && <div className="muted">{formatBytes(first.size)}</div>}
                  </td>
                  <td className="mono">{r.group ? parentOf(first.group!.slice(0, -1)) || "/" : parentOf(first.key) || "/"}</td>
                  <td>{first.type === "version" ? "Replaced by a newer upload" : first.deletedBy ?? "Outside Drey"}</td>
                  <td>{formatDateTime(first.deletedAt)}</td>
                  <td>{first.goneAt ? formatDate(first.goneAt) : "Kept until you delete it"}</td>
                  <td>
                    <button type="button" onClick={() => run("restore", r.items)}>
                      Restore
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {loading && <p role="status">Reading versions…</p>}
      {next && !loading && (
        <button type="button" onClick={() => load(next)}>
          Load more
        </button>
      )}
    </>
  );
}
