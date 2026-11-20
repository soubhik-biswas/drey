"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, apiUrl, errorText } from "@/client/api";
import { fileHref, monthLabel } from "@/client/format";

type Item = { key: string; name: string; kind: string; at: number; thumb: boolean; bucketId: number; bucketName: string };
type Resp = { items: Item[]; next: number | null; counts: { all: number; image: number; video: number }; years: number[] };

export default function PhotosPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [meta, setMeta] = useState<Omit<Resp, "items" | "next"> | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [kind, setKind] = useState("");
  const [bucket, setBucket] = useState("");
  const [buckets, setBuckets] = useState<{ id: number; name: string }[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api<{ buckets: { id: number; name: string }[] }>("/buckets").then((r) => setBuckets(r.buckets), () => {});
  }, []);

  async function load(before?: number, replace = !before) {
    setLoading(true);
    try {
      const q = new URLSearchParams({ ...(before ? { before: String(before) } : {}), ...(kind ? { kind } : {}), ...(bucket ? { bucket } : {}) });
      const r = await api<Resp>(`/photos?${q}`);
      setItems((prev) => (replace ? r.items : [...prev, ...r.items]));
      setNext(r.next);
      setMeta({ counts: r.counts, years: r.years });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, bucket]);

  const groups = new Map<string, Item[]>();
  for (const i of items) {
    const m = monthLabel(i.at);
    groups.set(m, [...(groups.get(m) ?? []), i]);
  }

  return (
    <>
      <h1>Photos</h1>
      <div className="row">
        <label>
          Show{" "}
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">All · {meta?.counts.all.toLocaleString() ?? "…"}</option>
            <option value="image">Photos · {meta?.counts.image.toLocaleString() ?? "…"}</option>
            <option value="video">Videos · {meta?.counts.video.toLocaleString() ?? "…"}</option>
          </select>
        </label>
        {buckets.length > 1 && (
          <label>
            From{" "}
            <select value={bucket} onChange={(e) => setBucket(e.target.value)}>
              <option value="">All buckets</option>
              {buckets.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {meta && meta.years.length > 1 && (
          <nav aria-label="Jump to year" className="row">
            {meta.years.map((y) => (
              <button key={y} type="button" onClick={() => load(new Date(y + 1, 0, 1).getTime(), true)}>
                {y}
              </button>
            ))}
          </nav>
        )}
      </div>
      <p className="muted">Photos and videos from every bucket, by date taken (or last change when there's no date in the file). It's a view: each file stays in its own folder. Grey squares are thumbnails still being made.</p>
      {error && <p className="error">{error}</p>}
      {!loading && !items.length && <p>No photos or videos yet.</p>}
      {[...groups].map(([month, list]) => (
        <section key={month}>
          <h2>
            {month} <span className="muted">· {list.length.toLocaleString()}</span>
          </h2>
          <div className="grid">
            {list.map((i) => (
              <Link key={i.bucketId + i.key} href={fileHref(i.bucketName, i.key)} className="tile" title={i.key}>
                {i.thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="thumb" src={apiUrl("/thumb", { bucket: i.bucketId, key: i.key })} alt={i.name} loading="lazy" />
                ) : (
                  <div className="thumb">{i.kind === "video" ? "VIDEO" : i.name.split(".").pop()?.toUpperCase()}</div>
                )}
                <div style={{ fontSize: 12 }}>{i.name}</div>
              </Link>
            ))}
          </div>
        </section>
      ))}
      {loading && <p role="status">Loading…</p>}
      {next && !loading && (
        <button type="button" onClick={() => load(next)}>
          Show older
        </button>
      )}
    </>
  );
}
