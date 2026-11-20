"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, apiUrl, ApiError, errorText } from "@/client/api";
import { uploads } from "@/client/uploader";
import { filesFromDrop } from "@/client/uploader";
import { downloadItems, saveToFolder } from "@/client/download";
import { fileHref, folderHref, formatBytes, formatDate, formatDateTime, ROLE_LABEL } from "@/client/format";
import { ShareDialog } from "./ShareDialog";

type Folder = { key: string; name: string; items: number; bytes: number; lastModified: number | null; shared: number };
type FileItem = {
  key: string;
  name: string;
  size: number;
  lastModified: number;
  kind: string;
  storageClass: string;
  archived: boolean;
  thumb: boolean;
  shared: number;
  uploadedBy: string | null;
};
type Listing = {
  bucket: {
    id: number;
    name: string;
    region: string;
    reachable: boolean;
    lastError: string | null;
    lastErrorCode: string | null;
    lastErrorAt: number | null;
    lastGoodScanAt: number | null;
    versioning: string | null;
  };
  prefix: string;
  role: string;
  you: string;
  can: { upload: boolean; modify: boolean; share: boolean; download: boolean };
  crumbs: { name: string; prefix: string; accessible: boolean }[];
  folders: Folder[];
  files: FileItem[];
  error: string | null;
  scanning: boolean;
};

export type BrowserLinks = { folder: (bucketName: string, prefix: string) => string; file: (bucketName: string, key: string) => string };

const appLinks: BrowserLinks = { folder: folderHref, file: fileHref };

type Sort = "name" | "size" | "modified";

function useViewMode(): ["grid" | "list", (v: "grid" | "list") => void] {
  const [mode, setMode] = useState<"grid" | "list">("grid");
  useEffect(() => {
    try {
      const v = localStorage.getItem("drey-view");
      if (v === "grid" || v === "list") setMode(v);
    } catch {}
  }, []);
  return [
    mode,
    (v) => {
      setMode(v);
      try {
        localStorage.setItem("drey-view", v);
      } catch {}
    },
  ];
}

export function Browser({ bucketId, prefix, links = appLinks, rootPrefix = "" }: { bucketId: number; prefix: string; links?: BrowserLinks; rootPrefix?: string }) {
  const [data, setData] = useState<Listing | null>(null);
  const [loadError, setLoadError] = useState<{ status: number; message: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [view, setView] = useViewMode();
  const [sort, setSort] = useState<Sort>("name");
  const [dropping, setDropping] = useState(false);
  const [panel, setPanel] = useState<null | "folder" | "move" | "rename" | "delete" | "share">(null);
  const [input, setInput] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState(false);
  const [recent, setRecent] = useState<FileItem[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);

  const load = useCallback(
    async (refresh = false) => {
      setLoading(true);
      try {
        const r = await api<Listing>(`/list?bucket=${bucketId}&prefix=${encodeURIComponent(prefix)}${refresh ? "&refresh=1" : ""}`);
        setData(r);
        setLoadError(null);
      } catch (err) {
        setLoadError({ status: err instanceof ApiError ? err.status : 0, message: errorText(err) });
      } finally {
        setLoading(false);
      }
    },
    [bucketId, prefix],
  );

  useEffect(() => {
    setSelected(new Set());
    setPanel(null);
    void load();
  }, [load]);

  useEffect(() => {
    if (prefix) return setRecent([]);
    api<{ files: FileItem[] }>(`/recent?bucket=${bucketId}`).then(
      (r) => setRecent(r.files),
      () => setRecent([]),
    );
  }, [bucketId, prefix]);

  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const off = uploads().onDone((job) => {
      if (job.bucketId === bucketId && (job.key ?? "").startsWith(prefix)) {
        clearTimeout(t);
        t = setTimeout(() => load(), 800);
      }
    });
    return () => {
      off();
      clearTimeout(t);
    };
  }, [bucketId, prefix, load]);

  const files = useMemo(() => {
    const list = [...(data?.files ?? [])].filter((f) => !mine || f.uploadedBy === data?.you);
    if (sort === "size") list.sort((a, b) => b.size - a.size);
    if (sort === "modified") list.sort((a, b) => b.lastModified - a.lastModified);
    return list;
  }, [data, sort, mine]);

  const toggle = (key: string) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setSelected(next);
    setActionError("");
  };

  const selectedKeys = [...selected];
  const selectedBytes =
    selectedKeys.reduce((a, k) => a + (data?.files.find((f) => f.key === k)?.size ?? data?.folders.find((f) => f.key === k)?.bytes ?? 0), 0) ?? 0;
  const single = selectedKeys.length === 1 ? selectedKeys[0] : null;
  const nameOfKey = (k: string) => k.replace(/\/$/, "").split("/").pop() ?? k;

  function addFiles(list: { file: File; path?: string }[]) {
    if (!data?.can.upload || !list.length) return;
    uploads().add(list, bucketId, prefix);
  }

  async function act(fn: () => Promise<string | void>) {
    setBusy(true);
    setActionError("");
    setNotice("");
    try {
      const msg = await fn();
      if (msg) setNotice(msg);
      setPanel(null);
      setSelected(new Set());
      await load();
    } catch (err) {
      setActionError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data && !loadError) return <p role="status">Loading the folder…</p>;
  if (loadError && !data) {
    return (
      <div className="panel" role="alert">
        <h2>{loadError.status === 403 ? "You don't have access to this folder" : loadError.status === 404 ? "This folder isn't in the bucket" : "Couldn't open this folder"}</h2>
        <p>{loadError.message}</p>
        <button type="button" onClick={() => load(true)}>
          Try again
        </button>
      </div>
    );
  }
  if (!data) return null;

  const bucketName = data.bucket.name;
  const unreachable = !!data.error && !data.folders.length && !data.files.length;
  const isEmpty = !data.folders.length && !data.files.length && !data.error;

  return (
    <div
      className={dropping ? "dropping" : undefined}
      onDragOver={(e) => {
        if (!data.can.upload) return;
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDropping(false);
      }}
      onDrop={async (e) => {
        e.preventDefault();
        setDropping(false);
        if (!data.can.upload) return;
        addFiles(await filesFromDrop(e.dataTransfer));
      }}
    >
      <nav aria-label="Path" className="row mono">
        {data.crumbs.map((c, i) => {
          const last = i === data.crumbs.length - 1;
          const reachable = c.accessible && c.prefix.length >= rootPrefix.length;
          return (
            <span key={c.prefix} className="row">
              {last || !reachable ? <span aria-current={last ? "page" : undefined}>{c.name}</span> : <Link href={links.folder(bucketName, c.prefix)}>{c.name}</Link>}
              {!last && <span aria-hidden="true">/</span>}
            </span>
          );
        })}
      </nav>

      <div className="row" style={{ margin: "10px 0" }}>
        {data.can.upload && (
          <>
            <button type="button" onClick={() => fileInput.current?.click()}>
              Upload files
            </button>
            <button type="button" onClick={() => folderInput.current?.click()}>
              Upload a folder
            </button>
            <button type="button" onClick={() => (setPanel("folder"), setInput(""))}>
              New folder
            </button>
          </>
        )}
        {data.can.share && !selectedKeys.length && (
          <button type="button" onClick={() => setPanel("share")}>
            Share this {prefix ? "folder" : "bucket"}
          </button>
        )}
        <button type="button" onClick={() => load(true)} disabled={loading}>
          {loading ? "Refreshing…" : "Refresh"}
        </button>
        <label>
          View{" "}
          <select value={view} onChange={(e) => setView(e.target.value as "grid" | "list")}>
            <option value="grid">Grid</option>
            <option value="list">List</option>
          </select>
        </label>
        <label>
          Sort{" "}
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="name">Name</option>
            <option value="modified">Last change</option>
            <option value="size">Size</option>
          </select>
        </label>
        <span className="muted">Your role: {ROLE_LABEL[data.role]}</span>
        {data.role !== "owner" && data.files.some((f) => f.uploadedBy === data.you) && (
          <label>
            <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Added by you · {data.files.filter((f) => f.uploadedBy === data.you).length}
          </label>
        )}
        {data.can.download && !data.can.share && (data.folders.length > 0 || data.files.length > 0) && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              act(async () => {
                const keys = [...data.folders.map((f) => f.key), ...data.files.map((f) => f.key)];
                const saved = await saveToFolder(bucketId, keys, setNotice);
                if (!saved) await downloadItems(bucketId, keys, `${nameOfKey(prefix) || bucketName}.zip`, setNotice);
                return "Download finished.";
              })
            }
          >
            Download all
          </button>
        )}
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            addFiles([...(e.target.files ?? [])].map((file) => ({ file })));
            e.target.value = "";
          }}
        />
        <input
          ref={folderInput}
          type="file"
          multiple
          hidden
          {...({ webkitdirectory: "" } as Record<string, string>)}
          onChange={(e) => {
            addFiles([...(e.target.files ?? [])].map((file) => ({ file, path: file.webkitRelativePath || file.name })));
            e.target.value = "";
          }}
        />
      </div>

      {data.scanning && <p className="muted">Drey is still reading this bucket. Folders fill in as they're read.</p>}
      {data.error && !unreachable && data.bucket.reachable && (
        <p className="warn" role="status">
          Showing the last index. The bucket didn't answer just now: {data.error}
        </p>
      )}
      {notice && <p className="ok">{notice}</p>}

      {selectedKeys.length > 0 && (
        <div className="panel row" role="region" aria-label="Selection">
          <strong>
            {selectedKeys.length} selected · {formatBytes(selectedBytes)}
          </strong>
          {data.can.share && single && (
            <button type="button" onClick={() => setPanel("share")}>
              Share
            </button>
          )}
          {data.can.download && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  await downloadItems(bucketId, selectedKeys, `${nameOfKey(prefix) || bucketName}.zip`, setNotice);
                })
              }
            >
              Download
            </button>
          )}
          {data.can.modify && (
            <>
              <button type="button" onClick={() => (setPanel("move"), setInput(prefix))}>
                Move
              </button>
              {single && (
                <button type="button" onClick={() => (setPanel("rename"), setInput(nameOfKey(single)))}>
                  Rename
                </button>
              )}
              <button type="button" onClick={() => setPanel("delete")}>
                Delete
              </button>
            </>
          )}
          <button type="button" onClick={() => setSelected(new Set())}>
            Clear selection
          </button>
        </div>
      )}

      {panel === "folder" && (
        <form
          className="panel row"
          onSubmit={(e) => {
            e.preventDefault();
            act(async () => {
              await api("/folders", { body: { bucket: bucketId, prefix, name: input } });
            });
          }}
        >
          <label>
            Folder name <input autoFocus required value={input} onChange={(e) => setInput(e.target.value)} />
          </label>
          <button type="submit" disabled={busy}>
            Create
          </button>
          <button type="button" onClick={() => setPanel(null)}>
            Cancel
          </button>
        </form>
      )}
      {panel === "move" && (
        <form
          className="panel row"
          onSubmit={(e) => {
            e.preventDefault();
            act(async () => {
              const r = await api("/files/move", { body: { bucket: bucketId, keys: selectedKeys, dest: input } });
              return `Moved ${r.moved} file(s).`;
            });
          }}
        >
          <label>
            Move to folder (S3 path){" "}
            <input className="mono" autoFocus value={input} onChange={(e) => setInput(e.target.value)} placeholder="Photos/2026/" />
          </label>
          <button type="submit" disabled={busy}>
            {busy ? "Moving…" : "Move"}
          </button>
          <button type="button" onClick={() => setPanel(null)}>
            Cancel
          </button>
          <span className="muted">S3 has no move: Drey copies each file, then deletes the original.</span>
        </form>
      )}
      {panel === "rename" && single && (
        <form
          className="panel row"
          onSubmit={(e) => {
            e.preventDefault();
            act(async () => {
              await api("/files/rename", { body: { bucket: bucketId, key: single, name: input } });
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
        <div className="panel">
          <p>
            Delete {selectedKeys.length} item{selectedKeys.length === 1 ? "" : "s"}
            {selectedKeys.some((k) => k.endsWith("/")) ? " and everything inside" : ""}?{" "}
            {data.bucket.versioning === "Enabled"
              ? "Versioning is on, so the owner can bring them back from Recently deleted."
              : "Versioning is off for this bucket, so this can't be undone."}
          </p>
          <div className="row">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  const r = await api("/files/delete", { body: { bucket: bucketId, keys: selectedKeys } });
                  return `Deleted ${r.deleted} file(s).${r.recoverable ? " You can bring them back from Recently deleted." : ""}`;
                })
              }
            >
              {busy ? "Deleting…" : "Delete"}
            </button>
            <button type="button" onClick={() => setPanel(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {panel === "share" && (
        <ShareDialog
          bucketId={bucketId}
          target={single ?? prefix}
          targetName={single ? nameOfKey(single) : prefix ? nameOfKey(prefix) : bucketName}
          onClose={() => (setPanel(null), load())}
        />
      )}
      {actionError && (
        <p className="error" role="alert">
          {actionError}
        </p>
      )}

      {(unreachable || !data.bucket.reachable) && data.error && (
        <div className="panel" role="alert">
          <h2>Drey can't reach {bucketName}</h2>
          <p>You can browse names from the index, but files won't open or upload.</p>
          <div className="row">
            {data.can.share && <Link href="/settings/storage">Update access key</Link>}
            <button type="button" onClick={() => load(true)}>
              Try again
            </button>
          </div>
          {data.bucket.lastGoodScanAt && <p className="muted">Showing the index from the last good scan, {formatDateTime(data.bucket.lastGoodScanAt)}.</p>}
          <h3>What happened</h3>
          <p>{data.bucket.lastError ?? data.error}</p>
          <p className="mono muted">
            {data.bucket.lastErrorCode ?? "error"} · ListObjectsV2 · {data.bucket.region}
            {data.bucket.lastErrorAt ? ` · first seen ${formatDateTime(data.bucket.lastErrorAt)}` : ""}
          </p>
          <h3>Your files are fine</h3>
          <p>Nothing was moved or deleted. Shares from this bucket come back when access does.</p>
        </div>
      )}
      {isEmpty && (
        <div className="panel">
          <h2>{prefix ? "This folder is empty" : "This bucket is empty"}</h2>
          <p>
            {data.can.upload
              ? `Drop files or whole folders anywhere on this page. They upload straight to ${bucketName}${data.bucket.region ? ` in ${data.bucket.region}` : ""}, keeping their folder names.`
              : "Nothing has been added here yet."}
          </p>
          {data.can.upload && (
            <div className="row">
              <button type="button" onClick={() => fileInput.current?.click()}>
                Upload files
              </button>
              <button type="button" onClick={() => folderInput.current?.click()}>
                Upload a folder
              </button>
            </div>
          )}
          {data.can.share && !prefix && (
            <ul>
              <li>
                <Link href="/backup">Back up your phone</Link>: install Drey on your phone and send new camera photos here.
              </li>
              <li>
                <button type="button" onClick={() => setPanel("share")}>
                  Invite someone
                </button>{" "}
                Give family or a client their own folder with an end date.
              </li>
              <li>
                <Link href="/settings/storage/connect">Files already in S3?</Link> Connect that bucket too. Drey reads it where it is.
              </li>
            </ul>
          )}
        </div>
      )}
      {!prefix && recent.length > 0 && !isEmpty && (
        <section>
          <h3>Recent</h3>
          <ul>
            {recent.map((f) => (
              <li key={f.key}>
                <Link href={links.file(bucketName, f.key)}>{f.name}</Link>{" "}
                <span className="muted">
                  {formatBytes(f.size)} · {formatDate(f.lastModified)} · <span className="mono">{f.key}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {view === "grid" ? (
        <div className="grid">
          {data.folders.map((f) => (
            <div key={f.key} className={`tile${selected.has(f.key) ? " selected" : ""}`}>
              <label className="row">
                <input type="checkbox" checked={selected.has(f.key)} onChange={() => toggle(f.key)} aria-label={`Select ${f.name}`} />
                <Link href={links.folder(bucketName, f.key)}>📁 {f.name}</Link>
              </label>
              <div className="muted">
                {f.items.toLocaleString()} items{f.shared ? ` · Shared` : ""}
              </div>
            </div>
          ))}
          {files.map((f) => (
            <div key={f.key} className={`tile${selected.has(f.key) ? " selected" : ""}`}>
              <Link href={links.file(bucketName, f.key)} aria-label={`Open ${f.name}`}>
                {f.thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="thumb" src={apiUrl("/thumb", { bucket: bucketId, key: f.key })} alt="" loading="lazy" />
                ) : (
                  <div className="thumb">{f.archived ? "ARCHIVED" : f.name.split(".").pop()?.toUpperCase()}</div>
                )}
              </Link>
              <label className="row">
                <input type="checkbox" checked={selected.has(f.key)} onChange={() => toggle(f.key)} aria-label={`Select ${f.name}`} />
                <span>{f.name}</span>
              </label>
              <div className="muted">
                {formatBytes(f.size)} · {formatDate(f.lastModified)}
                {f.shared ? " · Shared" : ""}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">
                <span className="muted">Select</span>
              </th>
              <th scope="col">Name</th>
              <th scope="col">Size</th>
              <th scope="col">Modified</th>
              <th scope="col">Storage class</th>
              <th scope="col">Sharing</th>
            </tr>
          </thead>
          <tbody>
            {data.folders.map((f) => (
              <tr key={f.key} className={selected.has(f.key) ? "selected" : undefined}>
                <td>
                  <input type="checkbox" checked={selected.has(f.key)} onChange={() => toggle(f.key)} aria-label={`Select ${f.name}`} />
                </td>
                <td>
                  <Link href={links.folder(bucketName, f.key)}>📁 {f.name}</Link> <span className="muted">{f.items.toLocaleString()} items</span>
                </td>
                <td>{formatBytes(f.bytes)}</td>
                <td>{formatDate(f.lastModified)}</td>
                <td>—</td>
                <td>{f.shared ? `${f.shared} share${f.shared === 1 ? "" : "s"}` : "—"}</td>
              </tr>
            ))}
            {files.map((f) => (
              <tr key={f.key} className={selected.has(f.key) ? "selected" : undefined}>
                <td>
                  <input type="checkbox" checked={selected.has(f.key)} onChange={() => toggle(f.key)} aria-label={`Select ${f.name}`} />
                </td>
                <td>
                  <Link href={links.file(bucketName, f.key)}>{f.name}</Link>
                </td>
                <td>{formatBytes(f.size)}</td>
                <td>{formatDateTime(f.lastModified)}</td>
                <td className="mono">
                  {f.storageClass}
                  {f.archived && <div className="warn">Restore to open</div>}
                </td>
                <td>{f.shared ? `${f.shared} share${f.shared === 1 ? "" : "s"}` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data.files.some((f) => f.archived) && (
        <p className="muted">Glacier files need a restore from S3 before they can be opened. Restores take minutes to hours and cost extra in AWS.</p>
      )}
      {single && <Details bucketId={bucketId} itemKey={single} />}
    </div>
  );
}

function Details({ bucketId, itemKey }: { bucketId: number; itemKey: string }) {
  const [d, setD] = useState<Record<string, any> | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    setD(null);
    setError("");
    api(`/object?bucket=${bucketId}&key=${encodeURIComponent(itemKey)}`).then(setD, (err) => setError(errorText(err)));
  }, [bucketId, itemKey]);
  if (error) return <p className="error">{error}</p>;
  if (!d) return <p className="muted">Loading details…</p>;
  return (
    <aside className="panel" aria-label="Details">
      <h3>{d.name}</h3>
      <dl>
        <dt>S3 path</dt>
        <dd className="mono">{d.key}</dd>
        {d.type === "folder" ? (
          <>
            <dt>Contents</dt>
            <dd>
              {(d.stats.kinds.image ?? 0).toLocaleString()} photos · {(d.stats.kinds.video ?? 0).toLocaleString()} videos · {d.stats.items.toLocaleString()} files · {d.stats.folders.toLocaleString()} folders
            </dd>
            <dt>Size</dt>
            <dd>{formatBytes(d.stats.bytes)}</dd>
            <dt>Last change</dt>
            <dd>{formatDateTime(d.stats.lastModified)}</dd>
          </>
        ) : (
          <>
            <dt>Size</dt>
            <dd>{formatBytes(d.size)}</dd>
            <dt>Last change</dt>
            <dd>{formatDateTime(d.lastModified)}</dd>
            <dt>Type</dt>
            <dd>{d.contentType ?? "—"}</dd>
            <dt>Storage class</dt>
            <dd className="mono">{d.storageClass}</dd>
          </>
        )}
      </dl>
      {d.shares?.length > 0 && (
        <>
          <h4>Shared with</h4>
          <ul>
            {d.shares.map((s: any) => (
              <li key={s.id}>
                {s.kind === "link" ? "Link" : s.person?.name ?? s.person?.email} · {ROLE_LABEL[s.role]} · ends {formatDate(s.endsAt)}
              </li>
            ))}
          </ul>
        </>
      )}
    </aside>
  );
}
