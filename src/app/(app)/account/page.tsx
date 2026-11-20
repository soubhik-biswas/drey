"use client";

import { useEffect, useState } from "react";
import { startRegistration } from "@simplewebauthn/browser";
import { api, errorText } from "@/client/api";
import { formatDate } from "@/client/format";

type Passkey = { id: string; name: string | null; createdAt: number; lastUsedAt: number | null };

export default function AccountPage() {
  const [me, setMe] = useState<{ name: string; email: string; role: string } | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState({ current: "", next: "" });
  const [passkeys, setPasskeys] = useState<Passkey[]>([]);
  const [keyName, setKeyName] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api("/state").then((s) => {
      setMe(s.me);
      setName(s.me?.name ?? "");
      setEmail(s.me?.email ?? "");
    });
    api<{ passkeys: Passkey[] }>("/me/passkeys").then((r) => setPasskeys(r.passkeys));
  }, []);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setError("");
    setMsg("");
    try {
      await fn();
      setMsg(ok);
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function addPasskey() {
    await run(async () => {
      const { challengeId, options } = await api("/auth/passkey/register-options", { body: {} });
      const response = await startRegistration({ optionsJSON: options });
      const r = await api<{ passkeys: Passkey[] }>("/auth/passkey/register", { body: { challengeId, response, name: keyName || "Passkey" } });
      setPasskeys(r.passkeys);
      setKeyName("");
    }, "Passkey added.");
  }

  if (!me) return <p>Loading…</p>;
  return (
    <>
      <h1>Your account</h1>
      {msg && <p className="ok">{msg}</p>}
      {error && <p className="error">{error}</p>}
      <form
        className="stack panel"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => api("/me", { method: "PATCH", body: me.role === "owner" ? { name, email } : { name } }), "Saved.");
        }}
      >
        <h2>Profile</h2>
        <label className="field">
          Name <input value={name} onChange={(e) => setName(e.target.value)} required />
        </label>
        <label className="field">
          Email <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} readOnly={me.role !== "owner"} />
          {me.role !== "owner" && <span className="muted">Your invite set this email. Ask the owner to change it.</span>}
        </label>
        <div>
          <button type="submit">Save profile</button>
        </div>
      </form>
      <form
        className="stack panel"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => api("/me", { method: "PATCH", body: { currentPassword: pw.current, newPassword: pw.next } }).then(() => setPw({ current: "", next: "" })), "Password changed. Other devices were signed out.");
        }}
      >
        <h2>Password</h2>
        <label className="field">
          Current password <input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required autoComplete="current-password" />
        </label>
        <label className="field">
          New password <input type="password" minLength={12} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required autoComplete="new-password" />
        </label>
        <div>
          <button type="submit">Change password</button>
        </div>
      </form>
      <section className="panel stack">
        <h2>Passkeys</h2>
        <p className="muted">Sign in with your fingerprint, face or device PIN instead of a password. Passkeys need the address Drey runs at (HTTPS, or localhost).</p>
        <ul>
          {passkeys.map((p) => (
            <li key={p.id}>
              {p.name} · added {formatDate(p.createdAt)} · last used {p.lastUsedAt ? formatDate(p.lastUsedAt) : "never"}{" "}
              <button type="button" onClick={() => run(() => api<{ passkeys: Passkey[] }>(`/me/passkeys/${encodeURIComponent(p.id)}`, { method: "DELETE", body: {} }).then((r) => setPasskeys(r.passkeys)), "Passkey removed.")}>
                Remove
              </button>
            </li>
          ))}
        </ul>
        <div className="row">
          <input placeholder="Name, like “MacBook”" value={keyName} onChange={(e) => setKeyName(e.target.value)} aria-label="Passkey name" />
          <button type="button" onClick={addPasskey}>
            Add a passkey
          </button>
        </div>
      </section>
    </>
  );
}
