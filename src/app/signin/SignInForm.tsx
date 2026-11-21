"use client";

import { useState } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import { api, errorText } from "@/client/api";
import { safeNext } from "@/client/redirect";
import { Banner, Button, Field, InlinePanel, Input, Logo } from "@/components/ui";
import { AuthCard, AuthShell } from "@/components/auth/AuthShell";
import { TwoStepForm } from "@/components/auth/TwoStepForm";

export function SignInForm({ dreyName, host, next }: { dreyName: string; host: string; next?: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"" | "password" | "passkey">("");
  const [showReset, setShowReset] = useState(false);
  const [ticket, setTicket] = useState("");

  const go = () => {
    location.href = safeNext(next, location.origin);
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy("password");
    setError("");
    try {
      const r = await api<{ twoStep?: { ticket: string } }>("/auth/signin", { body: { email, password } });
      if (r.twoStep) {
        setTicket(r.twoStep.ticket);
        setPassword("");
        setBusy("");
        return;
      }
      go();
    } catch (err) {
      setError(errorText(err));
      setBusy("");
    }
  }

  async function passkey() {
    setBusy("passkey");
    setError("");
    try {
      const { challengeId, options } = await api("/auth/passkey/login-options", { body: {} });
      const response = await startAuthentication({ optionsJSON: options });
      await api("/auth/passkey/login", { body: { challengeId, response } });
      go();
    } catch (err) {
      setError(errorText(err));
      setBusy("");
    }
  }

  if (ticket)
    return (
      <AuthShell>
        <AuthCard>
          <TwoStepForm
            ticket={ticket}
            dreyName={dreyName}
            onSignedIn={({ recoveryLeft }) => {
              if (recoveryLeft === undefined) go();
              else location.href = "/account#two-step";
            }}
            onRestart={() => setTicket("")}
          />
        </AuthCard>
        <p className="mt-6 text-center text-caption text-muted">Drey · open source drive</p>
      </AuthShell>
    );

  return (
    <AuthShell>
      <AuthCard>
        <div className="flex flex-col items-center text-center">
          <Logo size={56} draw decorative />
          <h1 className="mt-3.5 text-h2 tracking-[-0.01em] text-ink">Sign in to {dreyName}</h1>
          {host && <p className="mt-1 text-small text-muted">{host}</p>}
        </div>

        <Button variant="primary" size="lg" block icon="passkey" type="button" onClick={passkey} disabled={!!busy} loading={busy === "passkey"} className="mt-6">
          {busy === "passkey" ? "Waiting for your passkey" : "Continue with passkey"}
        </Button>

        <div className="my-5 flex items-center gap-3 text-small text-muted" aria-hidden="true">
          <span className="h-px flex-1 bg-line" />
          or
          <span className="h-px flex-1 bg-line" />
        </div>

        <form onSubmit={submit} className="flex flex-col gap-3">
          <Field label="Email">
            <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username webauthn" />
          </Field>
          <Field label="Password">
            <Input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          </Field>
          {error && (
            <Banner
              tone="bad"
              action={
                !showReset && (
                  <Button size="sm" type="button" onClick={() => setShowReset(true)}>
                    Forgot it?
                  </Button>
                )
              }
            >
              {error}
            </Banner>
          )}
          <Button type="submit" size="lg" block disabled={!!busy} loading={busy === "password"} className="mt-1">
            {busy === "password" ? "Signing in" : "Sign in"}
          </Button>
        </form>

        <p className="mt-4 text-center text-small text-muted">
          <button
            type="button"
            onClick={() => setShowReset(!showReset)}
            aria-expanded={showReset}
            className="hit-area relative rounded-xs text-link underline underline-offset-[3px] hover:text-ink"
          >
            Forgot your password?
          </button>
        </p>

        {showReset && (
          <InlinePanel title="Forgot your password?" icon="key-lock" onClose={() => setShowReset(false)} className="mt-4">
            <p className="text-body text-ink">Ask the owner to send you a reset link from People.</p>
            <p className="mt-3 text-small text-muted">Owner locked out? On the server, run</p>
            <pre className="mt-1.5 overflow-x-auto rounded-sm bg-sunken px-3 py-2 font-mono text-small text-ink">docker compose exec drey npm run drey -- reset-password</pre>
          </InlinePanel>
        )}
      </AuthCard>
      <p className="mt-6 text-center text-caption text-muted">Drey · open source drive</p>
    </AuthShell>
  );
}
