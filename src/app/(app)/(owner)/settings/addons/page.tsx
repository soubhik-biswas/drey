"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { SettingsNav } from "../SettingsNav";

const TYPES: [string, string][] = [
  ["pdf", "PDF"],
  ["docx", "Word .docx and PowerPoint .pptx"],
  ["odf", "OpenDocument text and slides"],
  ["text", "Text, Markdown, CSV and code"],
  ["sheets", "Spreadsheets (.xlsx, .ods)"],
  ["ocr", "Text in photos (slow)"],
];

export default function AddonsPage() {
  const [data, setData] = useState<any>(null);
  const [buckets, setBuckets] = useState<{ id: number; name: string }[]>([]);
  const [error, setError] = useState("");
  const [showFailed, setShowFailed] = useState(false);
  const load = () => api("/settings").then(setData, (e) => setError(errorText(e)));
  useEffect(() => {
    void load();
    api<{ buckets: { id: number; name: string }[] }>("/buckets").then((r) => setBuckets(r.buckets));
  }, []);

  async function patch(addons: Record<string, unknown>) {
    setError("");
    try {
      await api("/settings", { method: "PATCH", body: { addons } });
      await load();
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (!data) return <p>{error || "Loading…"}</p>;
  const a = data.settings.addons;
  const c = data.content;
  const env = data.environment;
  const chosenBuckets: number[] = a.searchBuckets ?? buckets.map((b) => b.id);
  return (
    <>
      <h1>Add-ons</h1>
      <SettingsNav />
      <p className="muted">Add-ons run inside Drey's background worker. They read files with short-lived signed addresses and never change anything in your bucket.</p>
      {error && <p className="error">{error}</p>}
      <section className="panel stack">
        <h2>Search</h2>
        <p>Finds words inside PDFs, documents and text files.</p>
        <label>
          <input type="checkbox" checked={a.search} onChange={(e) => patch({ search: e.target.checked })} /> On
        </label>
        {a.search && (
          <>
            <p>
              <strong>{a.searchPaused ? "Paused" : "Running"}</strong>{" "}
              <button type="button" onClick={() => patch({ searchPaused: !a.searchPaused })}>
                {a.searchPaused ? "Resume" : "Pause"}
              </button>
            </p>
            <p>
              Documents read {c.indexed.toLocaleString()} · Waiting {c.pending.toLocaleString()} · Couldn't read {c.failed.toLocaleString()}{" "}
              {c.failed > 0 && (
                <button type="button" onClick={() => setShowFailed(!showFailed)}>
                  {showFailed ? "Hide" : "See why"}
                </button>
              )}
            </p>
            {showFailed && (
              <ul className="mono">
                {c.failedExamples.map((k: string) => (
                  <li key={k}>{k}</li>
                ))}
              </ul>
            )}
            <fieldset>
              <legend>File types to read</legend>
              {TYPES.map(([id, label]) => (
                <label key={id} style={{ display: "block" }}>
                  <input
                    type="checkbox"
                    checked={a.searchTypes.includes(id)}
                    disabled={(id === "pdf" && !c.pdf) || (id === "ocr" && !c.ocr)}
                    onChange={(e) => patch({ searchTypes: e.target.checked ? [...a.searchTypes, id] : a.searchTypes.filter((t: string) => t !== id) })}
                  />{" "}
                  {label}
                  {id === "pdf" && !c.pdf && <span className="warn"> · needs pdftotext (poppler-utils)</span>}
                  {id === "ocr" && !c.ocr && <span className="warn"> · needs tesseract</span>}
                </label>
              ))}
            </fieldset>
            <fieldset>
              <legend>Buckets</legend>
              {buckets.map((b) => (
                <label key={b.id} style={{ display: "block" }} className="mono">
                  <input
                    type="checkbox"
                    checked={chosenBuckets.includes(b.id)}
                    onChange={(e) => patch({ searchBuckets: e.target.checked ? [...chosenBuckets, b.id] : chosenBuckets.filter((id) => id !== b.id) })}
                  />{" "}
                  {b.name}
                </label>
              ))}
            </fieldset>
            <p className="muted">Reading a file downloads it from S3 to this server, which counts as data transfer in AWS when Drey runs outside the bucket's region.</p>
            <div>
              <button type="button" onClick={() => api("/addons/search/reindex", { body: {} }).then(load, (e) => setError(errorText(e)))}>
                Read everything again
              </button>
            </div>
          </>
        )}
      </section>
      <section className="panel">
        <h2>Video posters and details</h2>
        <p>Uses ffmpeg to grab a frame for each video's tile and ffprobe to read its length and format. It reads the start of the video straight from S3.</p>
        <label>
          <input type="checkbox" checked={a.posters} onChange={(e) => patch({ posters: e.target.checked })} /> On
        </label>
        {!env.ffmpeg && <p className="warn">ffmpeg isn't installed on this server.</p>}
      </section>
    </>
  );
}
