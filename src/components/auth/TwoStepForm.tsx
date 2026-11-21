"use client";

import { useId, useState } from "react";
import { ApiError, api, errorText } from "@/client/api";
import { formatDay } from "@/client/format";
import { Banner, Button, Checkbox, Field, Input } from "@/components/ui";
import { CodeInput } from "./CodeInput";

type Done = { recoveryLeft?: number };

const linkButton = "hit-area relative rounded-xs text-link underline underline-offset-[3px] hover:text-ink";

export function TwoStepForm({
  ticket,
  dreyName,
  onSignedIn,
  onRestart,
  restartLabel = "Sign in again",
  heading: Heading = "h1",
  initialMode = "code",
}: {
  ticket: string;
  dreyName: string;
  onSignedIn: (done: Done) => void;
  onRestart: () => void;
  restartLabel?: string;
  heading?: "h1" | "h2";
  initialMode?: "code" | "recovery";
}) {
  const [mode, setMode] = useState<"code" | "recovery">(initialMode);
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState("");
  const [trust, setTrust] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; code?: string } | null>(null);
  const [shake, setShake] = useState(0);
  const hintId = useId();
  const trustUntil = formatDay(Date.now() + 30 * 86400_000);

  async function verify(digits = code) {
    if (busy) return;
    if (mode === "code" && digits.length !== 6) {
      setError({ text: "Enter all 6 digits from your authenticator app." });
      setShake((n) => n + 1);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const body = mode === "code" ? { ticket, code: digits, trust } : { ticket, recoveryCode: recovery };
      const r = await api<{ recoveryLeft?: number }>("/auth/two-step", { body });
      onSignedIn({ recoveryLeft: r.recoveryLeft });
    } catch (err) {
      setError({ text: errorText(err), code: err instanceof ApiError ? err.code : undefined });
      setShake((n) => n + 1);
      if (mode === "code") setCode("");
      setBusy(false);
    }
  }

  const switchMode = (next: "code" | "recovery") => {
    setMode(next);
    setError(null);
    setCode("");
    setRecovery("");
  };

  const fix =
    error?.code === "two_step_expired" ? (
      <Button size="sm" type="button" onClick={onRestart}>
        {restartLabel}
      </Button>
    ) : error?.code === "rate_limited" ? undefined : mode === "code" ? (
      <Button size="sm" type="button" onClick={() => switchMode("recovery")}>
        Use a recovery code
      </Button>
    ) : (
      <Button size="sm" type="button" onClick={() => switchMode("code")}>
        Use my app instead
      </Button>
    );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void verify();
      }}
      className="motion-safe:animate-rise-in"
    >
      {mode === "code" ? (
        <>
          <Heading className="text-h2 tracking-[-0.01em] text-ink">Enter your 6-digit code</Heading>
          <p id={hintId} className="mt-1.5 text-[15px] leading-[22px] text-muted">
            Open your authenticator app and type the code for {dreyName}.
          </p>
          <div className="mt-6">
            <CodeInput
              value={code}
              onChange={(v) => {
                setCode(v);
                if (error) setError(null);
              }}
              onComplete={(v) => void verify(v)}
              shake={shake}
              invalid={!!error}
              disabled={busy}
              autoFocus
              describedBy={hintId}
            />
          </div>
          <Checkbox
            className="mt-5"
            checked={trust}
            onCheckedChange={setTrust}
            label="Trust this computer for 30 days"
            description={`Skip this step here until ${trustUntil}. Only on a computer that is yours.`}
          />
        </>
      ) : (
        <>
          <Heading className="text-h2 tracking-[-0.01em] text-ink">Use a recovery code</Heading>
          <p className="mt-1.5 text-[15px] leading-[22px] text-muted">Each code works once. They are in the file you saved when you turned on two-step sign-in.</p>
          <Field label="Recovery code" hint="8 letters and numbers. The dash is optional." className="mt-5">
            <Input
              autoFocus
              value={recovery}
              onChange={(e) => {
                setRecovery(e.target.value);
                if (error) setError(null);
              }}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={20}
              required
              invalid={!!error}
              inputClassName="font-mono tracking-[0.08em] uppercase"
            />
          </Field>
        </>
      )}

      {error && (
        <Banner tone="bad" className="mt-4" action={fix}>
          {error.text}
        </Banner>
      )}

      <Button type="submit" variant="primary" size="lg" block loading={busy} className="mt-5">
        {busy ? "Checking" : "Verify"}
      </Button>

      <p className="mt-4 text-center text-small text-muted">
        {mode === "code" ? (
          <>
            No phone with you?{" "}
            <button type="button" className={linkButton} onClick={() => switchMode("recovery")}>
              Use a recovery code
            </button>
          </>
        ) : (
          <button type="button" className={linkButton} onClick={() => switchMode("code")}>
            Use the code from my app instead
          </button>
        )}
      </p>
      <p className="mt-2 text-center text-small text-muted">
        <button type="button" className={linkButton} onClick={onRestart}>
          {restartLabel}
        </button>
      </p>
    </form>
  );
}
