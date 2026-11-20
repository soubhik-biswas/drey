"use client";

import { useState } from "react";
import { api, errorText } from "@/client/api";
import { fileHref, folderHref } from "@/client/format";

export function InviteForm({ token, email }: { token: string; email: string }) {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await api(`/invites/${token}/accept`, { body: { name, password } });
      const s = r.share;
      location.href = s.targetType === "file" ? fileHref(s.bucketName, s.target) : folderHref(s.bucketName, s.target);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="stack panel">
      <h3>Set up your guest account</h3>
      <label className="field">
        Email
        <input type="email" value={email} readOnly autoComplete="username" />
      </label>
      <label className="field">
        Your name
        <input required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
      </label>
      <label className="field">
        Choose a password
        <input type="password" required minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        <span className="muted">At least 12 characters.</span>
      </label>
      {error && <p className="error">{error}</p>}
      <div>
        <button type="submit" disabled={busy}>
          Accept and open
        </button>
      </div>
    </form>
  );
}
