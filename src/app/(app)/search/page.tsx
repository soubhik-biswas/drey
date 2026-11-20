"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { fileHref, folderHref, formatBytes, formatDate } from "@/client/format";

type Hit = {
  bucketId: number;
  bucketName: string;
  key: string;
  name: string;
  folder: boolean;
  size: number | null;
  lastModified: number | null;
  kind: string | null;
  snippet?: string;
  page?: number | null;
  match: "name" | "content";
  shared?: boolean;
};

function Highlight({ text, q }: { text: string; q: string }) {
  const terms = q.split(/\s+/).filter(Boolean).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!terms.length) return <>{text}</>;
  const parts = text.split(new RegExp(`(${terms.join("|")})`, "ig"));
  return <>{parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p))}</>;
}

function Snippet({ text }: { text: string }) {
  const parts = text.split(/«|»/);
  return <>{parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p))}</>;
}

export default function SearchPage() {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [since, setSince] = useState("");
  const [shared, setShared] = useState("");
  const [bucket, setBucket] = useState("");
  const [buckets, setBuckets] = useState<{ id: number; name: string }[]>([]);
  const [isOwner, setIsOwner] = useState(false);
  const [result, setResult] = useState<{ hits: Hit[]; stats: { names: number; docs: number; ms: number } } | null>(null);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const initial = new URLSearchParams(location.search).get("q");
    if (initial) setQ(initial);
    input.current?.focus();
    api("/state").then((s) => setIsOwner(s.me?.role === "owner"));
    api<{ buckets: { id: number; name: string }[] }>("/buckets").then((r) => setBuckets(r.buckets), () => {});
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!q.trim()) return setResult(null);
    const t = setTimeout(() => {
      const params = new URLSearchParams({ q, ...(kind ? { kind } : {}), ...(since ? { since } : {}), ...(shared ? { shared } : {}), ...(bucket ? { bucket } : {}) });
      api(`/search?${params}`).then(
        (r) => (setResult(r), setError("")),
        (e) => setError(errorText(e)),
      );
      history.replaceState(null, "", `/search?q=${encodeURIComponent(q)}`);
    }, 250);
    return () => clearTimeout(t);
  }, [q, kind, since, shared, bucket]);

  const names = result?.hits.filter((h) => h.match === "name") ?? [];
  const inside = result?.hits.filter((h) => h.match === "content") ?? [];
  const href = (h: Hit) => (h.folder ? folderHref(h.bucketName, h.key) : fileHref(h.bucketName, h.key));

  return (
    <>
      <h1>Search</h1>
      <input ref={input} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search all buckets" aria-label="Search" style={{ width: "100%", maxWidth: 640 }} />
      <div className="row" style={{ marginTop: 8 }}>
        {buckets.length > 1 && (
          <select value={bucket} onChange={(e) => setBucket(e.target.value)} aria-label="Bucket">
            <option value="">All buckets</option>
            {buckets.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        )}
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type">
          <option value="">Any type</option>
          <option value="image">Photos</option>
          <option value="video">Videos</option>
          <option value="audio">Audio</option>
          <option value="pdf">PDFs</option>
          <option value="text">Text and code</option>
          <option value="document">Documents</option>
          <option value="archive">Archives</option>
        </select>
        <select value={since} onChange={(e) => setSince(e.target.value)} aria-label="When">
          <option value="">Any time</option>
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
          <option value="year">This year</option>
        </select>
        {isOwner && (
          <select value={shared} onChange={(e) => setShared(e.target.value)} aria-label="Shared">
            <option value="">Shared or not</option>
            <option value="yes">Shared</option>
            <option value="no">Not shared</option>
          </select>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      {result && !result.hits.length && <p>Nothing matches “{q}”.</p>}
      {names.length > 0 && (
        <section>
          <h2>Names and paths · {names.length}</h2>
          <ul>
            {names.map((h) => (
              <li key={h.bucketId + h.key}>
                <Link href={href(h)}>
                  {h.folder ? "📁 " : ""}
                  <Highlight text={h.name} q={q} />
                </Link>{" "}
                <span className="mono muted">
                  {h.bucketName}/{h.key.slice(0, h.key.length - h.name.length - (h.folder ? 1 : 0))}
                </span>{" "}
                <span className="muted">
                  {h.folder ? "" : `${formatBytes(h.size)} · ${formatDate(h.lastModified)}`}
                  {h.shared ? " · Shared" : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {inside.length > 0 && (
        <section>
          <h2>Inside files · {inside.length}</h2>
          <ul>
            {inside.map((h) => (
              <li key={h.bucketId + h.key}>
                <Link href={href(h)}>{h.name}</Link>
                {h.page ? <span className="muted"> · page {h.page}</span> : null} <span className="muted">· {formatDate(h.lastModified)}</span>
                {h.snippet && (
                  <div className="muted">
                    <Snippet text={h.snippet} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {result && (
        <p className="muted">
          Searched {result.stats.names.toLocaleString()} names and {result.stats.docs.toLocaleString()} indexed documents in {result.stats.ms} ms. Guests only ever see results from what's shared with them. Turn on the Search add-on in Settings to search inside files.
        </p>
      )}
    </>
  );
}
