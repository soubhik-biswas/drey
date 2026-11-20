"use client";

import { useState } from "react";
import { api, errorText } from "@/client/api";

export function ResetForm({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await api(`/reset/${token}`, { body: { password } });
      location.href = "/";
    } catch (err) {
      setError(errorText(err));
    }
  }
  return (
    <form onSubmit={submit} className="stack">
      <label className="field">
        New password
        <input type="password" required minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        <span className="muted">At least 12 characters. You'll be signed out everywhere else.</span>
      </label>
      {error && <p className="error">{error}</p>}
      <div>
        <button type="submit">Save password</button>
      </div>
    </form>
  );
}
