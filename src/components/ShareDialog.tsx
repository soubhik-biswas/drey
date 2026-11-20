"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { endsIn, formatDate, formatDateTime, fromDateInput, ROLE_LABEL, ROLE_TEXT, toDateInput } from "@/client/format";

export type Share = {
  id: number;
  bucketId: number;
  bucketName?: string;
  target: string;
  targetType: string;
  targetName: string;
  kind: "user" | "link";
  role: string;
  endsAt: number;
  createdAt: number;
  status: string;
  hasPassword: boolean;
  allowDownload: boolean;
  lastUsedAt: number | null;
  message: string | null;
  url: string | null;
  person: { id: number | null; name: string | null; email: string | null } | null;
};

export function ShareRow({ share, onChange }: { share: Share; onChange: () => void }) {
  const [ends, setEnds] = useState(toDateInput(share.endsAt));
  const [role, setRole] = useState(share.role);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  async function save(patch: Record<string, unknown>) {
    setError("");
    try {
      await api(`/shares/${share.id}`, { method: "PATCH", body: patch });
      onChange();
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function stop() {
    setError("");
    try {
      await api(`/shares/${share.id}`, { method: "DELETE", body: {} });
      onChange();
    } catch (err) {
      setError(errorText(err));
    }
  }

  const [resent, setResent] = useState<string | null>(null);
  async function resend() {
    setError("");
    try {
      const r = await api(`/shares/${share.id}/resend`, { body: {} });
      setResent(r.emailed ? "Sent again." : `Send this new link: ${r.url}`);
    } catch (err) {
      setError(errorText(err));
    }
  }
  const who = share.kind === "link" ? "Anyone with the link" : share.person?.name ?? share.person?.email ?? "Guest";
  return (
    <li className="panel">
      <div className="row">
        <strong>{who}</strong>
        {share.kind === "user" && share.person?.name && <span className="muted">{share.person.email}</span>}
        {share.status === "pending" && <span className="warn">Invite not accepted yet</span>}
        <span>
          {ROLE_LABEL[share.role]} · {share.status === "ended" || share.status === "stopped" ? share.status : endsIn(share.endsAt)} ({formatDate(share.endsAt)})
        </span>
        {share.hasPassword && <span className="muted">Password on</span>}
        {share.kind === "link" && <span className="muted">{share.allowDownload ? "Downloads allowed" : "View only"}</span>}
        <span className="muted">Last used {share.lastUsedAt ? formatDateTime(share.lastUsedAt) : "never"}</span>
      </div>
      {share.status === "pending" && (
        <div className="row">
          <button type="button" onClick={resend}>
            Resend invite
          </button>
          {resent && <span className="ok">{resent}</span>}
        </div>
      )}
      {share.url && (
        <div className="row">
          <input readOnly value={share.url} className="mono" style={{ flex: 1 }} aria-label="Share link" />
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(share.url!);
              setCopied(true);
            }}
          >
            {copied ? "Copied" : "Copy link"}
          </button>
          {typeof navigator !== "undefined" && "share" in navigator && (
            <button type="button" onClick={() => navigator.share({ title: share.targetName, url: share.url! }).catch(() => {})}>
              Send with another app
            </button>
          )}
        </div>
      )}
      {share.kind === "link" && share.status !== "stopped" && (
        <label>
          <input type="checkbox" checked={share.allowDownload} onChange={(e) => save({ allowDownload: e.target.checked })} /> Allow downloads
        </label>
      )}
      {share.status !== "stopped" && (
        <div className="row">
          <label>
            Role{" "}
            <select value={role} onChange={(e) => (setRole(e.target.value), save({ role: e.target.value }))}>
              {Object.keys(ROLE_TEXT)
                .filter((r) => r !== "uploader" || share.targetType !== "file")
                .map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Ends <input type="date" value={ends} min={toDateInput(Date.now() + 86400_000)} onChange={(e) => setEnds(e.target.value)} />
          </label>
          <button type="button" onClick={() => save({ endsAt: fromDateInput(ends) })}>
            Save end date
          </button>
          <button type="button" onClick={() => save({ endsAt: Math.max(share.endsAt, Date.now()) + 30 * 86400_000 })}>
            Extend 30 days
          </button>
          <button type="button" onClick={stop}>
            Stop sharing
          </button>
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </li>
  );
}

function endLabel(ms: number) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const text = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short" }).format(new Date(ms));
  return `${text} (${tz})`;
}

export function ShareDialog({ bucketId, target, targetName, onClose }: { bucketId: number; target: string; targetName: string; onClose: () => void }) {
  const isFile = target !== "" && !target.endsWith("/");
  const [shares, setShares] = useState<Share[]>([]);
  const [kind, setKind] = useState<"user" | "link">("user");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("viewer");
  const [ends, setEnds] = useState(toDateInput(Date.now() + 30 * 86400_000));
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [allowDownload, setAllowDownload] = useState(true);
  const [result, setResult] = useState<{ url: string; emailed: boolean; kind: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () =>
    api<{ shares: Share[] }>(`/shares?bucket=${bucketId}&target=${encodeURIComponent(target)}`)
      .then((r) => setShares(r.shares))
      .catch((err) => setError(errorText(err)));

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bucketId, target]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const r = await api("/shares", { body: { bucket: bucketId, target, kind, email, role, endsAt: fromDateInput(ends), password, message, allowDownload } });
      setResult({ url: r.url, emailed: r.emailed, kind });
      setEmail("");
      setPassword("");
      setMessage("");
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel" aria-label={`Share ${targetName}`}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2 style={{ margin: 0 }}>Share “{targetName}”</h2>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
      <p className="mono muted">{target || "(whole bucket)"}</p>
      <form onSubmit={submit} className="stack">
        <div className="row">
          <label>
            <input type="radio" checked={kind === "user"} onChange={() => setKind("user")} /> Invite a person by email
          </label>
          <label>
            <input type="radio" checked={kind === "link"} onChange={() => setKind("link")} /> Make a link
          </label>
        </div>
        {kind === "user" && (
          <label className="field">
            Email
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
        )}
        <fieldset>
          <legend>Role</legend>
          {Object.entries(ROLE_TEXT).map(([r, text]) => (
            <label key={r} style={{ display: "block" }}>
              <input type="radio" name="role" checked={role === r} disabled={r === "uploader" && isFile} onChange={() => setRole(r)} /> <strong>{ROLE_LABEL[r]}</strong> {text}
            </label>
          ))}
          {isFile && <p className="muted">Uploader is for folders only.</p>}
        </fieldset>
        <fieldset>
          <legend>Access ends</legend>
          <div className="row">
            {[1, 7, 30, 90].map((days) => (
              <button key={days} type="button" onClick={() => setEnds(toDateInput(Date.now() + days * 86400_000))} aria-pressed={ends === toDateInput(Date.now() + days * 86400_000)}>
                {days} day{days === 1 ? "" : "s"}
              </button>
            ))}
            <label>
              or pick a date <input type="date" required value={ends} min={toDateInput(Date.now() + 86400_000)} onChange={(e) => setEnds(e.target.value)} />
            </label>
          </div>
          <p className="muted">Ends {endLabel(fromDateInput(ends))}. Every share ends. You can extend it any time.</p>
        </fieldset>
        {kind === "link" && (
          <>
            <label className="field">
              Password (optional)
              <input type="text" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" />
            </label>
            <label>
              <input type="checkbox" checked={allowDownload} onChange={(e) => setAllowDownload(e.target.checked)} /> Allow downloads
            </label>
          </>
        )}
        <label className="field">
          Note in the invite (optional)
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={2} />
        </label>
        {error && <p className="error">{error}</p>}
        {result && (
          <div className="panel ok">
            {result.kind === "link" ? "Link made." : result.emailed ? "Invite sent by email." : "Invite made. Email isn't set up, so send this link yourself:"}
            <div className="row">
              <input readOnly value={result.url} className="mono" style={{ flex: 1 }} aria-label="Invite link" />
              <button type="button" onClick={() => navigator.clipboard?.writeText(result.url)}>
                Copy
              </button>
            </div>
          </div>
        )}
        <div>
          <button type="submit" disabled={busy}>
            {kind === "user" ? "Send invite" : "Make link"}
          </button>
        </div>
      </form>
      <h3>Who has access</h3>
      <p>You (owner) · everything</p>
      {shares.length ? (
        <ul style={{ listStyle: "none", padding: 0 }}>
          {shares.map((s) => (
            <ShareRow key={s.id} share={s} onChange={load} />
          ))}
        </ul>
      ) : (
        <p className="muted">Not shared yet.</p>
      )}
    </section>
  );
}
