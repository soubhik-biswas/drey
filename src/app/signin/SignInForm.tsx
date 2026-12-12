"use client";

import { useRef, useState } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import { api, ApiError, errorText } from "@/client/api";
import { formatTime } from "@/client/format";
import { safeNext } from "@/client/redirect";
import { flag } from "@/lib/flags";
import { Banner, Button, Field, Icon, InlinePanel, Input, Logo, buttonClass, useMediaQuery } from "@/components/ui";
import { AuthCard } from "@/components/auth/AuthShell";
import { TwoStepForm } from "@/components/auth/TwoStepForm";
import { PasswordInput } from "@/components/setup/WizardChrome";
import { DriveScene } from "@/components/welcome/DriveScene";

type Mode = "link" | "password";

function Shell({ children }: { children: React.ReactNode }) {
  const wide = useMediaQuery("(min-width: 1024px)");
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(440px,560px)_1fr]">
      <main className="paper-dots flex min-w-0 flex-col justify-center px-6 pt-[calc(40px+var(--safe-top))] pb-[calc(40px+var(--safe-bottom))] max-sm:px-4">
        <div className="mx-auto w-full max-w-[440px]">
          {children}
          <p className="mt-6 text-center text-caption text-muted">Drey · open source drive</p>
        </div>
      </main>
      {wide && (
        <aside aria-label="A look at your drive" className="relative min-w-0 border-l border-line">
          <DriveScene />
        </aside>
      )}
    </div>
  );
}

function OrganiseCard() {
  return (
    <a
      href="/organise"
      className="mt-4 flex items-center gap-3 rounded-lg border border-line bg-surface p-4 text-ink no-underline transition-colors duration-(--duration-quick) ease-drey hover:border-line-strong focus-visible:focus-ring"
    >
      <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sunken text-ink">
        <Icon name="wand" size={20} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">Smart Organise</span>
        <span className="block text-small text-muted">Tidy a folder on this computer. No sign-in needed.</span>
      </span>
      <span className={buttonClass({ size: "sm" })}>Try it</span>
    </a>
  );
}

export function SignInForm({
  dreyName,
  host,
  next,
  emailLinks = false,
  passkeys = false,
  mail = true,
  ownerReset,
}: {
  dreyName: string;
  host: string;
  next?: string;
  emailLinks?: boolean;
  passkeys?: boolean;
  mail?: boolean;
  ownerReset?: { where: string; command: string };
}) {
  const [mode, setMode] = useState<Mode>(emailLinks ? "link" : "password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [busy, setBusy] = useState<"" | "password" | "passkey" | "link">("");
  const [showReset, setShowReset] = useState(false);
  const [ticket, setTicket] = useState("");
  const [sent, setSent] = useState<{ to: string; until: number } | null>(null);
  const [recoveryNext, setRecoveryNext] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const go = () => {
    location.href = safeNext(next, location.origin);
  };

  function fail(err: unknown) {
    setError(errorText(err));
    setErrorCode(err instanceof ApiError ? (err.code ?? "") : "");
    setBusy("");
  }

  function switchMode(m: Mode) {
    setMode(m);
    setError("");
    setErrorCode("");
    setSent(null);
    setShowReset(false);
  }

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
      fail(err);
    }
  }

  async function sendLink(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy("link");
    setError("");
    try {
      const r = await api<{ expiresAt: number }>("/auth/email-link", { body: { email, next: safeNext(next) } });
      setSent({ to: email.trim(), until: r.expiresAt });
      setBusy("");
    } catch (err) {
      fail(err);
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
      fail(err);
    }
  }

  if (ticket)
    return (
      <Shell>
        <AuthCard>
          <TwoStepForm
            ticket={ticket}
            dreyName={dreyName}
            onSignedIn={({ recoveryLeft }) => {
              if (recoveryLeft === undefined) go();
              else location.href = "/account#two-step";
            }}
            onRestart={() => setTicket("")}
            initialMode={recoveryNext ? "recovery" : "code"}
          />
        </AuthCard>
        {flag("organise") && <OrganiseCard />}
      </Shell>
    );

  const textLink = "hit-area relative rounded-xs text-link underline underline-offset-[3px] hover:text-ink";

  return (
    <Shell>
      <AuthCard>
        <div className="flex flex-col items-center text-center">
          <Logo size={56} draw decorative />
          <h1 className="mt-3.5 text-h2 tracking-[-0.01em] text-ink">Sign in to {dreyName}</h1>
          {host && <p className="mt-1 text-small text-muted">{host}</p>}
        </div>

        {passkeys ? (
          <>
            <Button variant="primary" size="lg" block icon="passkey" type="button" onClick={passkey} disabled={!!busy} loading={busy === "passkey"} className="mt-6">
              {busy === "passkey" ? "Waiting for your passkey" : "Continue with passkey"}
            </Button>
            <div className="my-5 flex items-center gap-3 text-small text-muted" aria-hidden="true">
              <span className="h-px flex-1 bg-line" />
              or
              <span className="h-px flex-1 bg-line" />
            </div>
          </>
        ) : (
          <div className="mt-6" />
        )}

        {mode === "link" && sent ? (
          <div role="status">
            <InlinePanel title="Check your email" icon="mail">
              <p className="text-body text-ink">
                If <span className="font-semibold break-all">{sent.to}</span> has an account here, a sign-in link is on its way.
              </p>
              <p className="mt-1.5 text-small text-muted">It works once, until {formatTime(sent.until)}. Open it on this device or any other.</p>
              <div className="mt-4 flex flex-wrap gap-2 max-sm:flex-col">
                <Button type="button" icon="send" onClick={() => void sendLink()} loading={busy === "link"} disabled={!!busy} className="max-sm:w-full">
                  {busy === "link" ? "Sending" : "Send another link"}
                </Button>
                <Button type="button" variant="ghost" onClick={() => switchMode("link")} disabled={!!busy} className="max-sm:w-full">
                  Use a different email
                </Button>
              </div>
            </InlinePanel>
            {error && (
              <Banner tone="bad" className="mt-3" action={<Button size="sm" type="button" onClick={() => switchMode("password")}>Use my password</Button>}>
                {error}
              </Banner>
            )}
          </div>
        ) : mode === "link" ? (
          <form onSubmit={sendLink} className="flex flex-col gap-3">
            <Field label="Email" hint="We'll email you a link that signs you in. No password needed.">
              <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username webauthn" />
            </Field>
            {error && (
              <Banner
                tone="bad"
                action={
                  errorCode === "rate_limited" || errorCode === "email_links_off" ? (
                    <Button size="sm" type="button" onClick={() => switchMode("password")}>
                      Use my password
                    </Button>
                  ) : undefined
                }
              >
                {error}
              </Banner>
            )}
            <Button type="submit" variant={passkeys ? "default" : "primary"} size="lg" block icon="mail" disabled={!!busy} loading={busy === "link"} className="mt-1">
              {busy === "link" ? "Sending link" : "Email me a sign-in link"}
            </Button>
          </form>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-3">
            {recoveryNext && (
              <Banner tone="info" icon="key-lock" title="Lost your phone?" onDismiss={() => setRecoveryNext(false)}>
                Sign in with your password first. Then enter a recovery code in place of the code from your app.
              </Banner>
            )}
            <Field label="Email">
              <Input ref={emailRef} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username webauthn" />
            </Field>
            <Field label="Password">
              <PasswordInput ref={passwordRef} required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            </Field>
            {error && (
              <Banner
                tone="bad"
                action={
                  emailLinks ? (
                    <Button size="sm" type="button" onClick={() => switchMode("link")}>
                      Email me a link
                    </Button>
                  ) : (
                    !showReset && (
                      <Button size="sm" type="button" onClick={() => setShowReset(true)}>
                        Forgot it?
                      </Button>
                    )
                  )
                }
              >
                {error}
              </Banner>
            )}
            <Button type="submit" variant={passkeys ? "default" : "primary"} size="lg" block disabled={!!busy} loading={busy === "password"} className="mt-1">
              {busy === "password" ? "Signing in" : "Sign in"}
            </Button>
          </form>
        )}

        <p className="mt-4 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-small text-muted">
          {emailLinks && (
            <>
              <button type="button" onClick={() => switchMode(mode === "link" ? "password" : "link")} className={textLink}>
                {mode === "link" ? "Use my password" : "Email me a sign-in link instead"}
              </button>
              {mode === "password" && <span aria-hidden="true">·</span>}
            </>
          )}
          {mode === "password" && (
            <button type="button" onClick={() => setShowReset(!showReset)} aria-expanded={showReset} className={textLink}>
              Forgot your password?
            </button>
          )}
          {!(mode === "password" && recoveryNext) && (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => {
                  switchMode("password");
                  setRecoveryNext(true);
                  // The link disappears once the password form shows, so move focus into the form.
                  requestAnimationFrame(() => (email ? passwordRef : emailRef).current?.focus());
                }}
                className={textLink}
              >
                Use a recovery code
              </button>
            </>
          )}
        </p>

        {showReset && mode === "password" && (
          <InlinePanel title="Forgot your password?" icon="key-lock" onClose={() => setShowReset(false)} className="mt-4">
            {emailLinks ? (
              <p className="text-body text-ink">
                You can sign in with an email link instead. To set a new password, ask the owner to send you a reset link from People.
              </p>
            ) : mail ? (
              <p className="text-body text-ink">Ask the owner to send you a reset link from People.</p>
            ) : (
              <p className="text-body text-ink">
                This Drey can’t send email yet, so a reset link can’t be mailed to you. Ask the owner: they make a reset link in People and pass it to you themselves.
              </p>
            )}
            {ownerReset && (
              <>
                <p className="mt-3 text-small text-muted">Are you the owner? {ownerReset.where}</p>
                <pre className="mt-1.5 overflow-x-auto rounded-sm bg-sunken px-3 py-2 font-mono text-small text-ink">{ownerReset.command}</pre>
                <p className="mt-1.5 text-small text-muted">It prints a link that works once, for 7 days. Open it to choose a new password.</p>
              </>
            )}
          </InlinePanel>
        )}
      </AuthCard>
      {flag("organise") && <OrganiseCard />}
    </Shell>
  );
}
