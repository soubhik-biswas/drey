"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";

type Row = { id: number; at: number; actor: string; action: string; bucket_name: string | null; key: string | null; detail: string | null; source: string | null };

const LABELS: Record<string, string> = {
  "setup.owner": "finished setup",
  "auth.signin": "signed in",
  "auth.password": "changed their password",
  "passkey.add": "added a passkey",
  "bucket.connect": "connected a bucket",
  "bucket.disconnect": "disconnected a bucket",
  "bucket.credentials": "changed bucket credentials",
  "bucket.cors": "set browser access (CORS)",
  "bucket.versioning": "turned on versioning",
  "bucket.scan": "started a scan",
  "bucket.rebuild": "rebuilt the index",
  "bucket.unreachable": "lost access to",
  "bucket.reachable": "got access back to",
  "scan.found": "found changes made outside Drey in",
  "folder.create": "made a folder",
  "file.upload": "uploaded",
  "file.move": "moved",
  "file.rename": "renamed",
  "file.delete": "deleted",
  "file.undelete": "restored",
  "file.purge": "deleted forever",
  "file.restore-archive": "started a Glacier restore of",
  "share.invite": "shared",
  "share.link": "made a link to",
  "share.update": "changed a share on",
  "share.stop": "stopped sharing",
  "share.resend": "resent an invite to",
  "invite.accept": "accepted an invite to",
  "link.open": "opened",
  "link.unlock": "unlocked",
  "link.download": "downloaded from",
  "people.reset-link": "made a password reset link",
  "people.remove": "removed a guest",
  "settings.update": "changed settings",
  "settings.clear-thumbnails": "cleared thumbnails",
  "token.create": "made an API token",
  "token.revoke": "revoked an API token",
};

function describe(r: Row): string {
  let d: Record<string, unknown> = {};
  try {
    d = r.detail ? JSON.parse(r.detail) : {};
  } catch {}
  const bits: string[] = [];
  if (typeof d.count === "number") bits.push(`${d.count} file${d.count === 1 ? "" : "s"}`);
  if (typeof d.added === "number") bits.push(`${d.added} added, ${d.removed} removed`);
  if (d.role) bits.push(String(d.role));
  if (d.email) bits.push(`with ${d.email}`);
  if (d.code) bits.push(String(d.code));
  if (d.dest !== undefined) bits.push(`to ${d.dest || "/"}`);
  return bits.join(" · ");
}

const dayFmt = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const timeFmt = new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "2-digit", hour12: true });

function dayLabel(ms: number) {
  const d = new Date(ms);
  const today = new Date();
  const y = new Date(Date.now() - 86400_000);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  return `${same(d, today) ? "Today · " : same(d, y) ? "Yesterday · " : ""}${dayFmt.format(d)}`;
}

export default function ActivityPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [actors, setActors] = useState<string[]>([]);
  const [action, setAction] = useState("");
  const [actor, setActor] = useState("");
  const [more, setMore] = useState(true);
  const [error, setError] = useState("");
  const query = (before?: number) => new URLSearchParams({ ...(before ? { before: String(before) } : {}), ...(action ? { action } : {}), ...(actor ? { actor } : {}) });

  async function load(before?: number) {
    try {
      const r = await api<{ items: Row[]; actors: string[] }>(`/activity?${query(before)}`);
      setRows((prev) => (before ? [...prev, ...r.items] : r.items));
      setActors(r.actors);
      setMore(r.items.length === 100);
    } catch (e) {
      setError(errorText(e));
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action, actor]);

  const days = new Map<string, Row[]>();
  for (const r of rows) days.set(dayLabel(r.at), [...(days.get(dayLabel(r.at)) ?? []), r]);

  return (
    <>
      <h1>Activity</h1>
      <p className="muted">Every change made through Drey, by people, links, API tokens and the worker. Kept for 365 days. Changes made directly in S3 show up as “found by scan”, without a name.</p>
      <div className="row">
        <select value={actor} onChange={(e) => setActor(e.target.value)} aria-label="Who">
          <option value="">Anyone</option>
          {actors.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <select value={action} onChange={(e) => setAction(e.target.value)} aria-label="Actions">
          <option value="">All actions</option>
          <option value="file.">Files</option>
          <option value="share.">Sharing</option>
          <option value="link.">Links</option>
          <option value="auth.">Sign-ins</option>
          <option value="bucket.">Buckets</option>
          <option value="scan.">Scans</option>
          <option value="people.">People</option>
        </select>
        <a href={`/api/v1/activity.csv?${query()}`}>Export CSV</a>
      </div>
      {error && <p className="error">{error}</p>}
      {[...days].map(([day, list]) => (
        <section key={day}>
          <h2>{day}</h2>
          <table>
            <tbody>
              {list.map((r) => (
                <tr key={r.id}>
                  <td style={{ whiteSpace: "nowrap" }}>{timeFmt.format(new Date(r.at))}</td>
                  <td>
                    <strong>{r.actor}</strong> {LABELS[r.action] ?? r.action}{" "}
                    <span className="mono">{r.bucket_name ? `${r.bucket_name}/${r.key ?? ""}` : r.key ?? ""}</span> <span className="muted">{describe(r)}</span>
                  </td>
                  <td className="muted">{r.source ?? "web"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      {more && rows.length > 0 && (
        <button type="button" onClick={() => load(rows[rows.length - 1].id)}>
          Show older
        </button>
      )}
    </>
  );
}
