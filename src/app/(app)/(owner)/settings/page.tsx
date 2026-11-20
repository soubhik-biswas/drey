"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatDateTime } from "@/client/format";
import { SettingsNav } from "./SettingsNav";

type Token = { id: number; name: string; role: string; bucket_name: string | null; prefix: string; created_at: number; last_used_at: number | null };

export default function SettingsGeneral() {
  const [data, setData] = useState<any>(null);
  const [form, setForm] = useState<any>(null);
  const [mailPassword, setMailPassword] = useState("");
  const [tokens, setTokens] = useState<Token[]>([]);
  const [buckets, setBuckets] = useState<{ id: number; name: string }[]>([]);
  const [tokenForm, setTokenForm] = useState({ name: "", role: "uploader", bucket: "", prefix: "" });
  const [newToken, setNewToken] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const load = async () => {
    const r = await api("/settings");
    setData(r);
    setForm({ dreyName: r.settings.dreyName, timeZone: r.settings.timeZone, sessionDays: r.settings.sessionDays, reminders: r.settings.reminders, passkeys: r.settings.passkeys, mail: r.settings.mail });
    setTokens((await api<{ tokens: Token[] }>("/tokens")).tokens);
    setBuckets((await api<{ buckets: { id: number; name: string }[] }>("/buckets")).buckets);
  };
  useEffect(() => {
    load().catch((e) => setError(errorText(e)));
  }, []);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setError("");
    setMsg("");
    try {
      await fn();
      setMsg(ok);
      await load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  if (!data || !form) return <p>{error || "Loading…"}</p>;
  const env = data.environment;
  const set = (patch: any) => setForm({ ...form, ...patch });
  return (
    <>
      <h1>Settings</h1>
      <SettingsNav />
      {msg && <p className="ok">{msg}</p>}
      {error && <p className="error">{error}</p>}

      <form
        className="stack panel"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => api("/settings", { method: "PATCH", body: { dreyName: form.dreyName, timeZone: form.timeZone } }), "Saved.");
        }}
      >
        <h2>This Drey</h2>
        <label className="field">
          Name <input value={form.dreyName} onChange={(e) => set({ dreyName: e.target.value })} />
          <span className="muted">Shown to guests in invites and on links.</span>
        </label>
        <label className="field">
          Time zone
          <select value={form.timeZone} onChange={(e) => set({ timeZone: e.target.value })}>
            {data.timeZones.map((z: string) => (
              <option key={z}>{z}</option>
            ))}
          </select>
          <span className="muted">Used for share end times in emails and for the activity export.</span>
        </label>
        <p>
          Address <span className="mono">{env.publicUrl}</span>{" "}
          {env.publicUrlFromEnv ? <span className="muted">Set by DREY_PUBLIC_URL. With Docker, DREY_DOMAIN in deploy/.env and Caddy renews the certificate.</span> : <span className="warn">Guessed from this request. Set DREY_PUBLIC_URL.</span>}
        </p>
        <div>
          <button type="submit">Save</button>
        </div>
      </form>

      <form
        className="stack panel"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => api("/settings", { method: "PATCH", body: { mail: { ...form.mail, password: mailPassword || undefined }, reminders: form.reminders } }).then(() => setMailPassword("")), "Email settings saved.");
        }}
      >
        <h2>Email</h2>
        <p className="muted">Used for invites, reset links and share reminders. {env.mailFromEnv && !form.mail.host ? "SMTP_URL is set on the server and is used until you fill these in." : ""}</p>
        <label className="field">
          SMTP server <input value={form.mail.host} onChange={(e) => set({ mail: { ...form.mail, host: e.target.value } })} placeholder="smtp.fastmail.com" />
        </label>
        <label className="field">
          Port <input type="number" value={form.mail.port} onChange={(e) => set({ mail: { ...form.mail, port: Number(e.target.value) } })} />
        </label>
        <label>
          <input type="checkbox" checked={form.mail.secure} onChange={(e) => set({ mail: { ...form.mail, secure: e.target.checked } })} /> Use TLS from the start (port 465)
        </label>
        <label className="field">
          User <input value={form.mail.user} onChange={(e) => set({ mail: { ...form.mail, user: e.target.value } })} autoComplete="off" />
        </label>
        <label className="field">
          Password <input type="password" value={mailPassword} onChange={(e) => setMailPassword(e.target.value)} placeholder={form.mail.hasPassword ? "Saved. Type to change." : ""} autoComplete="new-password" />
        </label>
        <label className="field">
          From address <input value={form.mail.from} onChange={(e) => set({ mail: { ...form.mail, from: e.target.value } })} placeholder="Sen Home <drive@sen-home.net>" />
        </label>
        <label>
          <input type="checkbox" checked={form.reminders} onChange={(e) => set({ reminders: e.target.checked })} /> Remind guests 3 days before their access ends
        </label>
        <div className="row">
          <button type="submit">Save email settings</button>
          <button type="button" disabled={!env.mail} onClick={() => run(() => api("/settings/test-email", { body: {} }), `Test email sent to ${data.owner.email}.`)}>
            Send a test email
          </button>
        </div>
      </form>

      <section className="stack panel">
        <h2>Sign-in</h2>
        <p className="muted">How you and guests prove who they are. You have {data.ownerPasskeys} passkey(s); add them in Your account.</p>
        <label>
          <input type="checkbox" checked={form.passkeys.owner} onChange={(e) => run(() => api("/settings", { method: "PATCH", body: { passkeys: { owner: e.target.checked } } }), "Saved.")} /> Owner must use a passkey
        </label>
        <label>
          <input type="checkbox" checked={form.passkeys.guests} onChange={(e) => run(() => api("/settings", { method: "PATCH", body: { passkeys: { guests: e.target.checked } } }), "Saved.")} /> Guests must use a passkey once they've added one
        </label>
        <label>
          Stay signed in for{" "}
          <select value={form.sessionDays} onChange={(e) => run(() => api("/settings", { method: "PATCH", body: { sessionDays: Number(e.target.value) } }), "Saved. New sign-ins use this.")}>
            {[1, 7, 14, 30, 90, 365].map((d) => (
              <option key={d} value={d}>
                {d} day{d === 1 ? "" : "s"}
              </option>
            ))}
          </select>
        </label>
      </section>

      <section className="stack panel">
        <h2>API tokens</h2>
        <p className="muted">For scripts and the drey CLI. Tokens use the same /api/v1 as the app: send them as “Authorization: Bearer …”.</p>
        <ul>
          {tokens.map((t) => (
            <li key={t.id}>
              <strong>{t.name}</strong> · {t.role} · {t.bucket_name ? `${t.bucket_name}/${t.prefix}` : "every bucket"} · used {t.last_used_at ? formatDateTime(t.last_used_at) : "never"}{" "}
              <button type="button" onClick={() => run(() => api(`/tokens/${t.id}`, { method: "DELETE", body: {} }), "Token revoked.")}>
                Revoke
              </button>
            </li>
          ))}
        </ul>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              const r = await api("/tokens", { body: { ...tokenForm, bucket: tokenForm.bucket ? Number(tokenForm.bucket) : null } });
              setNewToken(r.token);
              setTokenForm({ name: "", role: "uploader", bucket: "", prefix: "" });
            }, "Token made.");
          }}
        >
          <input placeholder="Name, like backup-script" value={tokenForm.name} onChange={(e) => setTokenForm({ ...tokenForm, name: e.target.value })} required aria-label="Token name" />
          <select value={tokenForm.role} onChange={(e) => setTokenForm({ ...tokenForm, role: e.target.value })} aria-label="Role">
            <option value="viewer">Viewer (read only)</option>
            <option value="uploader">Uploader (add only)</option>
            <option value="editor">Editor</option>
          </select>
          <select value={tokenForm.bucket} onChange={(e) => setTokenForm({ ...tokenForm, bucket: e.target.value })} aria-label="Bucket">
            <option value="">Every bucket</option>
            {buckets.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          {tokenForm.bucket && <input className="mono" placeholder="Folder, like Backups/" value={tokenForm.prefix} onChange={(e) => setTokenForm({ ...tokenForm, prefix: e.target.value })} aria-label="Folder" />}
          <button type="submit">New token</button>
        </form>
        {newToken && (
          <div className="panel ok">
            Copy it now; Drey only shows it once: <input readOnly value={newToken} className="mono" style={{ width: "100%" }} aria-label="New token" />
          </div>
        )}
      </section>

      <section className="panel">
        <h2>This server</h2>
        <dl>
          <dt>Thumbnails</dt>
          <dd>{env.thumbnails ? "On" : "Off (DREY_THUMBNAILS=off)"}</dd>
          <dt>ffmpeg and ffprobe (video posters and details)</dt>
          <dd>{env.ffmpeg && env.ffprobe ? "Found" : "Not installed"}</dd>
          <dt>pdftoppm and pdftotext (PDF thumbnails and search)</dt>
          <dd>{env.pdftoppm && env.pdftotext ? "Found" : "Not installed (poppler-utils)"}</dd>
          <dt>tesseract (text in photos)</dt>
          <dd>{env.tesseract ? "Found" : "Not installed"}</dd>
        </dl>
      </section>
    </>
  );
}
