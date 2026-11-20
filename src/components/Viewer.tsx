"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, apiUrl, errorText } from "@/client/api";
import { formatBytes, formatDateTime, ROLE_LABEL } from "@/client/format";
import { ShareDialog } from "./ShareDialog";
import type { BrowserLinks } from "./Browser";
import { fileHref, folderHref } from "@/client/format";

type Detail = {
  type: "file";
  key: string;
  name: string;
  bucket: { id: number; name: string };
  role: string;
  can: { modify: boolean; share: boolean };
  kind: string;
  size: number;
  lastModified: number;
  contentType: string | null;
  storageClass: string;
  restore: "none" | "archived" | "restoring" | "restored";
  viewUrl: string | null;
  downloadUrl: string | null;
  prev: string | null;
  next: string | null;
  parentAccessible: boolean;
  previewable: boolean;
  uploadedBy: string | null;
  uploadedVia: string | null;
  media: { takenAt: number | null; width: number | null; height: number | null; camera: string | null; duration: number | null; info: string | null } | null;
  position: { index: number; total: number } | null;
  versions: { versionId: string; size: number; lastModified: number; latest: boolean }[];
};

function duration(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return m ? `${m} min ${s} s` : `${s} s`;
}

const BROWSER_IMAGES = /\.(jpe?g|png|gif|webp|avif|svg|bmp)$/i;
const SAFARI_IMAGES = /\.(heic|heif|tiff?)$/i;

function TextPreview({ url, size }: { url: string; size: number }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (size > 2 * 1024 ** 2) return;
    fetch(url)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`S3 answered ${r.status}`))))
      .then(setText, (e) => setError(errorText(e)));
  }, [url, size]);
  if (size > 2 * 1024 ** 2) return <p>This file is too big to preview ({formatBytes(size)}). Download it instead.</p>;
  if (error) return <p className="error">Couldn't load the preview: {error}. Check the bucket's CORS rule.</p>;
  if (text === null) return <p>Loading…</p>;
  return <pre className="text mono">{text}</pre>;
}

function ImagePreview({ d, onFail }: { d: Detail; onFail: () => void }) {
  const [src, setSrc] = useState(d.previewable ? apiUrl("/preview", { bucket: d.bucket.id, key: d.key }) : d.viewUrl!);
  useEffect(() => setSrc(d.previewable ? apiUrl("/preview", { bucket: d.bucket.id, key: d.key }) : d.viewUrl!), [d]);
  const usingPreview = src !== d.viewUrl;
  return (
    <div className="stack">
      <img className="viewer-media" src={src} alt={d.name} onError={() => (usingPreview ? setSrc(d.viewUrl!) : onFail())} />
      {usingPreview && <p className="muted">This preview is a resized copy made by the worker. Download gets the original from the bucket.</p>}
    </div>
  );
}

function Preview({ d }: { d: Detail }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [d.key]);
  if (d.restore === "archived" || d.restore === "restoring") return null;
  const url = d.viewUrl!;
  const noPreview = (
    <div className="panel">
      <h2>No preview for this file</h2>
      <p>
        {d.name} · {formatBytes(d.size)} · {d.contentType ?? "unknown type"}
      </p>
    </div>
  );
  if (failed) return noPreview;
  if (d.kind === "image" && (BROWSER_IMAGES.test(d.name) || SAFARI_IMAGES.test(d.name) || d.previewable)) {
    return <ImagePreview d={d} onFail={() => setFailed(true)} />;
  }
  if (d.kind === "video") {
    return (
      <div className="stack">
        <video className="viewer-media" src={url} controls preload="metadata" onError={() => setFailed(true)}>
          Your browser can't play this video. Download it instead.
        </video>
        <p className="muted">Streaming the original file from S3. Seeking only loads the part you jump to.</p>
        <p className="muted">
          <strong>Won't play?</strong> Some formats, like HEVC on older browsers or MKV, can't play here. Download it and open it in your video app.
        </p>
      </div>
    );
  }
  if (d.kind === "audio") return <audio src={url} controls onError={() => setFailed(true)} />;
  if (d.kind === "pdf") return <iframe src={url} title={d.name} style={{ width: "100%", height: "75vh", border: "1px solid #8884" }} />;
  if (d.kind === "text") return <TextPreview url={url} size={d.size} />;
  return noPreview;
}

export function Viewer({ bucketId, fileKey, links }: { bucketId: number; fileKey: string; links?: BrowserLinks }) {
  const router = useRouter();
  const l = links ?? { folder: folderHref, file: fileHref };
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [panel, setPanel] = useState<null | "share" | "rename" | "delete" | "move">(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");

  const load = () =>
    api<Detail>(`/object?bucket=${bucketId}&key=${encodeURIComponent(fileKey)}`).then(
      (r) => (setD(r), setError("")),
      (err) => setError(errorText(err)),
    );

  useEffect(() => {
    setD(null);
    setPanel(null);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bucketId, fileKey]);

  useEffect(() => {
    if (!d) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input, textarea, select, video, audio")) return;
      if (e.key === "ArrowLeft" && d.prev) router.push(l.file(d.bucket.name, d.prev));
      if (e.key === "ArrowRight" && d.next) router.push(l.file(d.bucket.name, d.next));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [d, router, l]);

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setActionError("");
    try {
      await fn();
    } catch (err) {
      setActionError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return (
      <div className="panel" role="alert">
        <h2>Couldn't open this file</h2>
        <p>{error}</p>
      </div>
    );
  }
  if (!d) return <p role="status">Loading…</p>;
  const parent = d.key.includes("/") ? d.key.slice(0, d.key.lastIndexOf("/") + 1) : "";

  return (
    <div className="stack">
      <div className="row">
        {d.parentAccessible ? (
          <Link href={l.folder(d.bucket.name, parent)}>← Back to {parent ? parent.replace(/\/$/, "").split("/").pop() : d.bucket.name}</Link>
        ) : (
          !links && <Link href="/shared">← Shared with you</Link>
        )}
        {d.prev && <Link href={l.file(d.bucket.name, d.prev)}>Previous</Link>}
        {d.next && <Link href={l.file(d.bucket.name, d.next)}>Next</Link>}
      </div>
      <h1 style={{ wordBreak: "break-all", margin: 0 }}>{d.name}</h1>
      <p className="mono muted" style={{ wordBreak: "break-all" }}>
        {d.bucket.name}/{d.key}
      </p>
      <p>
        {parent || d.bucket.name}
        {d.position ? ` · ${d.position.index} of ${d.position.total}` : ""} · {d.kind}
        {d.media?.width && d.media?.height ? ` · ${d.media.width} × ${d.media.height}` : ""} · Your role: {ROLE_LABEL[d.role]}
      </p>
      <details>
        <summary>Details</summary>
        <dl>
          {d.media?.takenAt && (
            <>
              <dt>{d.kind === "video" ? "Recorded" : "Taken"}</dt>
              <dd>{formatDateTime(d.media.takenAt)}</dd>
            </>
          )}
          {d.media?.camera && (
            <>
              <dt>Camera</dt>
              <dd>{d.media.camera}</dd>
            </>
          )}
          {d.media?.duration && (
            <>
              <dt>Length</dt>
              <dd>{duration(d.media.duration)}</dd>
            </>
          )}
          {d.media?.info && (
            <>
              <dt>Format</dt>
              <dd>{d.media.info}</dd>
            </>
          )}
          <dt>Size</dt>
          <dd>
            {formatBytes(d.size)}
            {d.media?.width && d.media?.height ? ` · ${d.media.width} × ${d.media.height}` : ""}
          </dd>
          <dt>Modified</dt>
          <dd>{formatDateTime(d.lastModified)}</dd>
          <dt>Type</dt>
          <dd>{d.contentType ?? "—"}</dd>
          {d.uploadedBy && (
            <>
              <dt>Uploaded by</dt>
              <dd>
                {d.uploadedBy}
                {d.uploadedVia ? ` · via ${d.uploadedVia === "link" ? "share link" : d.uploadedVia}` : ""}
              </dd>
            </>
          )}
          <dt>S3 key</dt>
          <dd className="mono">{d.key}</dd>
          <dt>Storage class</dt>
          <dd className="mono">{d.storageClass}</dd>
          {d.versions.length > 1 && (
            <>
              <dt>Versions</dt>
              <dd>
                {d.versions.length}
                <ul>
                  {d.versions.map((v) => (
                    <li key={v.versionId}>
                      {formatDateTime(v.lastModified)} · {formatBytes(v.size)}{" "}
                      {v.latest ? (
                        "(current)"
                      ) : (
                        <a href={apiUrl("/object/version", { bucket: d.bucket.id, key: d.key, versionId: v.versionId })} target="_blank" rel="noreferrer">
                          see older version
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              </dd>
            </>
          )}
        </dl>
      </details>
      <div className="row">
        {d.downloadUrl && <a href={d.downloadUrl}>Download</a>}
        {d.can.share && (
          <button type="button" onClick={() => setPanel("share")}>
            Share
          </button>
        )}
        {d.can.modify && (
          <>
            <button type="button" onClick={() => (setPanel("rename"), setInput(d.name))}>
              Rename
            </button>
            <button type="button" onClick={() => (setPanel("move"), setInput(parent))}>
              Move
            </button>
            <button type="button" onClick={() => setPanel("delete")}>
              Delete
            </button>
          </>
        )}
      </div>
      {panel === "move" && (
        <form
          className="panel row"
          onSubmit={(e) => {
            e.preventDefault();
            act(async () => {
              const r = await api("/files/move", { body: { bucket: bucketId, keys: [d.key], dest: input } });
              router.replace(l.file(d.bucket.name, r.to[0]));
            });
          }}
        >
          <label>
            Move to folder (S3 path) <input className="mono" autoFocus value={input} onChange={(e) => setInput(e.target.value)} />
          </label>
          <button type="submit" disabled={busy}>
            Move
          </button>
          <button type="button" onClick={() => setPanel(null)}>
            Cancel
          </button>
        </form>
      )}
      {(d.restore === "archived" || d.restore === "restoring") && (
        <div className="panel">
          <h2>{d.restore === "restoring" ? "Restoring from Glacier" : "This file is archived in Glacier"}</h2>
          <p>
            {d.restore === "restoring"
              ? "S3 is restoring a temporary copy. Standard restores take 3 to 5 hours (up to 12 for Deep Archive). Check back later."
              : "Glacier files need a restore before they can be opened or downloaded. It costs extra in AWS and the copy lasts 7 days."}
          </p>
          {d.restore === "archived" && d.can.share && (
            <div className="row">
              <button type="button" disabled={busy} onClick={() => act(async () => (await api("/files/restore-archive", { body: { bucket: bucketId, key: d.key, tier: "Standard" } }), await load()))}>
                Restore (Standard)
              </button>
              <button type="button" disabled={busy} onClick={() => act(async () => (await api("/files/restore-archive", { body: { bucket: bucketId, key: d.key, tier: "Bulk" } }), await load()))}>
                Restore (Bulk, cheaper and slower)
              </button>
            </div>
          )}
          {d.restore === "archived" && !d.can.share && <p>Ask the owner to restore it.</p>}
        </div>
      )}
      {panel === "share" && <ShareDialog bucketId={bucketId} target={d.key} targetName={d.name} onClose={() => setPanel(null)} />}
      {panel === "rename" && (
        <form
          className="panel row"
          onSubmit={(e) => {
            e.preventDefault();
            act(async () => {
              const r = await api("/files/rename", { body: { bucket: bucketId, key: d.key, name: input } });
              router.replace(l.file(d.bucket.name, r.to[0]));
            });
          }}
        >
          <label>
            New name <input autoFocus required value={input} onChange={(e) => setInput(e.target.value)} />
          </label>
          <button type="submit" disabled={busy}>
            Rename
          </button>
          <button type="button" onClick={() => setPanel(null)}>
            Cancel
          </button>
        </form>
      )}
      {panel === "delete" && (
        <div className="panel row">
          <span>Delete {d.name}?</span>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              act(async () => {
                await api("/files/delete", { body: { bucket: bucketId, keys: [d.key] } });
                router.replace(d.parentAccessible ? l.folder(d.bucket.name, parent) : "/shared");
              })
            }
          >
            Delete
          </button>
          <button type="button" onClick={() => setPanel(null)}>
            Cancel
          </button>
        </div>
      )}
      {actionError && <p className="error">{actionError}</p>}
      <Preview d={d} />
    </div>
  );
}
