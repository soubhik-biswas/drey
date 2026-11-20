"use client";

import { useEffect, useState } from "react";
import { errorText } from "@/client/api";
import { uploads } from "@/client/uploader";
import { destinations, type Dest } from "@/client/destinations";

function readShared(): Promise<File[]> {
  return new Promise((resolve) => {
    const open = indexedDB.open("drey-share", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("files", { autoIncrement: true });
    open.onerror = () => resolve([]);
    open.onsuccess = () => {
      const tx = open.result.transaction("files", "readonly");
      const req = tx.objectStore("files").getAll();
      req.onsuccess = () => resolve(req.result as File[]);
      req.onerror = () => resolve([]);
    };
  });
}

function clearShared() {
  const open = indexedDB.open("drey-share", 1);
  open.onsuccess = () => open.result.transaction("files", "readwrite").objectStore("files").clear();
}

export default function ShareTargetPage() {
  const [files, setFiles] = useState<File[]>([]);
  const [dests, setDests] = useState<Dest[]>([]);
  const [dest, setDest] = useState(0);
  const [folder, setFolder] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    readShared().then(setFiles);
    destinations().then(setDests, (e) => setError(errorText(e)));
  }, []);

  function send() {
    const d = dests[dest];
    if (!d) return;
    const sub = folder.trim().replace(/^\/+|\/+$/g, "");
    uploads().add(
      files.map((file) => ({ file, path: sub ? `${sub}/${file.name}` : file.name })),
      d.bucketId,
      d.prefix,
    );
    clearShared();
    setSent(true);
  }

  return (
    <>
      <h1>Save to Drey</h1>
      {error && <p className="error">{error}</p>}
      {!files.length && !sent && <p>Nothing was shared. Use your phone's share sheet and pick Drey.</p>}
      {files.length > 0 && !sent && (
        <div className="stack">
          <p>
            {files.length} file{files.length === 1 ? "" : "s"}: {files.map((f) => f.name).join(", ")}
          </p>
          <label className="field">
            Save to
            <select value={dest} onChange={(e) => setDest(Number(e.target.value))}>
              {dests.map((d, i) => (
                <option key={d.label} value={i}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Folder inside it (optional)
            <input className="mono" value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="Shared from phone" />
          </label>
          <div>
            <button type="button" onClick={send} disabled={!dests.length}>
              Upload
            </button>
          </div>
        </div>
      )}
      {sent && <p className="ok">Uploading. You can follow progress below.</p>}
    </>
  );
}
