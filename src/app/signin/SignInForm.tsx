"use client";

import { useState } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import { api, errorText } from "@/client/api";

export function SignInForm({ dreyName, host, next }: { dreyName: string; host: string; next?: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showReset, setShowReset] = useState(false);

  const go = () => {
    location.href = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/auth/signin", { body: { email, password } });
      go();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  async function passkey() {
    setBusy(true);
    setError("");
    try {
      const { challengeId, options } = await api("/auth/passkey/login-options", { body: {} });
      const response = await startAuthentication({ optionsJSON: options });
      await api("/auth/passkey/login", { body: { challengeId, response } });
      go();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <main style={{ maxWidth: 420, margin: "40px auto", padding: 16 }} className="stack">
      <h1>Sign in to {dreyName}</h1>
      {host && <p className="mono muted">{host}</p>}
      <button type="button" onClick={passkey} disabled={busy}>
        Sign in with a passkey
      </button>
      <p className="muted">or</p>
      <form onSubmit={submit} className="stack">
        <label className="field">
          Email
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username webauthn" />
        </label>
        <label className="field">
          Password
          <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="row">
          <button type="submit" disabled={busy}>
            Sign in
          </button>
          <button type="button" onClick={() => setShowReset(!showReset)} aria-expanded={showReset}>
            Forgot it?
          </button>
        </div>
      </form>
      {showReset && (
        <div className="panel">
          <p>
            <strong>Forgot your password?</strong> Ask the owner to send you a reset link from People.
          </p>
          <p>Owner locked out? On the server, run</p>
          <pre className="mono">docker compose exec drey npm run drey -- reset-password</pre>
        </div>
      )}
      <p className="muted">Drey · open source drive</p>
    </main>
  );
}
