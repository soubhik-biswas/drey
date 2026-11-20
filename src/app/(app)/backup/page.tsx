"use client";

import { useEffect, useState } from "react";
import { api, ApiError, errorText } from "@/client/api";
import { uploads } from "@/client/uploader";
import { useUploads } from "@/components/UploadPanel";
import { destinations, type Dest } from "@/client/destinations";
import { formatBytes } from "@/client/format";

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export default function BackupPage() {
  const [dests, setDests] = useState<Dest[]>([]);
  const [dest, setDest] = useState(0);
  const [folder, setFolder] = useState("Phone backup");
  const [byMonth, setByMonth] = useState(true);
  const [device, setDevice] = useState("");
  const [wifiOnly, setWifiOnly] = useState(false);
  const [error, setError] = useState("");
  const [last, setLast] = useState<string | null>(null);
  const jobs = useUploads();

  useEffect(() => {
    destinations().then(setDests, (e) => setError(errorText(e)));
    try {
      const saved = JSON.parse(localStorage.getItem("drey-backup") ?? "{}");
      if (saved.folder !== undefined) setFolder(saved.folder);
      if (saved.byMonth !== undefined) setByMonth(saved.byMonth);
      if (saved.last) setLast(saved.last);
      if (saved.device !== undefined) setDevice(saved.device);
      else setDevice(/iPhone/.test(navigator.userAgent) ? "iPhone" : /iPad/.test(navigator.userAgent) ? "iPad" : /Android/.test(navigator.userAgent) ? "Android phone" : "");
      if (saved.wifiOnly !== undefined) setWifiOnly(saved.wifiOnly);
    } catch {}
  }, []);

  async function start(list: FileList | null) {
    setError("");
    const d = dests[dest];
    if (!d || !list?.length) return;
    const conn = (navigator as unknown as { connection?: { type?: string } }).connection;
    if (wifiOnly && conn?.type && conn.type !== "wifi" && conn.type !== "ethernet") {
      setError("You're not on Wi-Fi, and “Only on Wi-Fi” is on. Connect to Wi-Fi or turn the setting off.");
      return;
    }
    const sub = [folder, device].map((p) => p.trim().replace(/^\/+|\/+$/g, "")).filter(Boolean).join("/");
    const prefix = d.prefix + (sub ? sub + "/" : "");
    try {
      if (sub) {
        let parent = d.prefix;
        for (const part of sub.split("/")) {
          try {
            await api("/folders", { body: { bucket: d.bucketId, prefix: parent, name: part } });
          } catch (err) {
            if (!(err instanceof ApiError && err.status === 409)) throw err;
          }
          parent += part + "/";
        }
      }
      const files = [...list].map((file) => {
        const t = new Date(file.lastModified || Date.now());
        return { file, path: byMonth ? `${t.getFullYear()}/${pad(t.getMonth() + 1)}/${file.name}` : file.name };
      });
      uploads().add(files, d.bucketId, prefix, "skipSame");
      const when = new Date().toISOString();
      setLast(when);
      localStorage.setItem("drey-backup", JSON.stringify({ folder, byMonth, last: when, device, wifiOnly }));
    } catch (err) {
      setError(errorText(err));
    }
  }

  const done = jobs.filter((j) => j.status === "done").length;
  const skipped = jobs.filter((j) => j.status === "skipped").length;
  const left = jobs.filter((j) => ["queued", "starting", "uploading", "paused"].includes(j.status)).reduce((a, j) => a + j.file.size - j.loaded, 0);
  return (
    <>
      <h1>Phone backup</h1>
      <p>Pick photos and videos from your camera roll. Drey uploads them straight to your bucket and skips any that are already there with the same name and size.</p>
      {error && <p className="error">{error}</p>}
      {!dests.length && <p className="muted">You don't have a folder you can upload to.</p>}
      {dests.length > 0 && (
        <div className="stack">
          <label className="field">
            Back up to
            <select value={dest} onChange={(e) => setDest(Number(e.target.value))}>
              {dests.map((d, i) => (
                <option key={d.label} value={i}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Folder
            <input className="mono" value={folder} onChange={(e) => setFolder(e.target.value)} />
          </label>
          <label className="field">
            This device's folder (optional)
            <input className="mono" value={device} onChange={(e) => setDevice(e.target.value)} placeholder="Pixel 9" />
          </label>
          <p className="mono muted">
            Save to {dests[dest]?.label}
            {[folder, device].filter((x) => x.trim()).map((x) => x.trim() + "/").join("")}
          </p>
          <label>
            <input type="checkbox" checked={byMonth} onChange={(e) => setByMonth(e.target.checked)} /> Sort into year and month folders (2026/11/…)
          </label>
          <label>
            <input type="checkbox" checked={wifiOnly} onChange={(e) => setWifiOnly(e.target.checked)} /> Only on Wi-Fi (where the browser can tell)
          </label>
          <p className="muted">Original quality: full size, nothing compressed.</p>
          <label className="button" style={{ border: "1px solid #888", display: "inline-block", width: "fit-content" }}>
            Choose photos and videos
            <input type="file" accept="image/*,video/*" multiple hidden onChange={(e) => (start(e.target.files), (e.target.value = ""))} />
          </label>
          {last && <p className="muted">Last backup started {new Date(last).toLocaleString()}.</p>}
          {jobs.length > 0 && (
            <p>
              Backing up {done + skipped} of {jobs.length} · {done} uploaded · {skipped} already backed up · {formatBytes(left)} left
            </p>
          )}
          <p className="muted">Keep Drey open until this finishes. Phones pause web apps in the background; big videos pick up from the last finished part next time.</p>
        </div>
      )}
    </>
  );
}
