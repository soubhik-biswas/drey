"use client";

import { useState } from "react";
import { api, ApiError, errorText } from "@/client/api";
import { formatTime } from "@/client/format";
import { Banner, Button } from "@/components/ui";
import { TwoStepForm } from "@/components/auth/TwoStepForm";

export function LinkContinue({ token, dreyName, expiresAt, timeZone }: { token: string; dreyName: string; expiresAt: number; timeZone: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; code: string } | null>(null);
  const [second, setSecond] = useState<{ ticket: string; next: string } | null>(null);

  async function go() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ next: string | null; twoStep?: { ticket: string } }>("/auth/email-link/redeem", { body: { token } });
      if (r.twoStep) {
        setSecond({ ticket: r.twoStep.ticket, next: r.next ?? "/" });
        setBusy(false);
        return;
      }
      location.href = r.next ?? "/";
    } catch (err) {
      setError({ text: errorText(err), code: err instanceof ApiError ? (err.code ?? "") : "" });
      setBusy(false);
    }
  }

  const ended = error?.code === "link_invalid" || error?.code === "passkey_required";

  if (second)
    return (
      <div className="mt-6">
        <TwoStepForm
          ticket={second.ticket}
          dreyName={dreyName}
          heading="h2"
          onSignedIn={({ recoveryLeft }) => {
            location.href = recoveryLeft === undefined ? second.next : "/account#two-step";
          }}
          onRestart={() => {
            location.href = "/signin";
          }}
        />
      </div>
    );

  return (
    <div className="mt-6 flex flex-col gap-3">
      {error && (
        <Banner
          tone="bad"
          action={
            ended ? (
              <Button size="sm" href="/signin">
                {error.code === "passkey_required" ? "Sign in with passkey" : "Get a new link"}
              </Button>
            ) : (
              <Button size="sm" type="button" onClick={() => void go()}>
                Try again
              </Button>
            )
          }
        >
          {error.text}
        </Banner>
      )}
      <Button variant="primary" size="lg" block onClick={() => void go()} loading={busy} disabled={busy || ended}>
        {busy ? "Signing in" : `Continue to ${dreyName}`}
      </Button>
      <p className="text-center text-small text-muted">This link works once, until {formatTime(expiresAt, { timeZone })}.</p>
    </div>
  );
}
