"use client";

import { useState } from "react";
import { api, errorText } from "@/client/api";
import { Banner, Button, Field, Input } from "@/components/ui";
import { TwoStepForm } from "@/components/auth/TwoStepForm";

export function ResetForm({ token, dreyName }: { token: string; dreyName: string }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ticket, setTicket] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const r = await api<{ twoStep?: { ticket: string } }>(`/reset/${token}`, { body: { password } });
      if (r.twoStep) {
        setTicket(r.twoStep.ticket);
        setBusy(false);
        return;
      }
      location.href = "/";
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }
  if (ticket)
    return (
      <div className="mt-6 flex flex-col gap-5">
        <Banner tone="ok">Your new password is saved. Two-step sign-in is on, so finish with your code.</Banner>
        <TwoStepForm
          ticket={ticket}
          dreyName={dreyName}
          heading="h2"
          restartLabel="Go to sign in"
          onSignedIn={({ recoveryLeft }) => {
            location.href = recoveryLeft === undefined ? "/" : "/account#two-step";
          }}
          onRestart={() => {
            location.href = "/signin";
          }}
        />
      </div>
    );

  return (
    <form onSubmit={submit} className="mt-6 flex flex-col gap-3">
      <Field label="New password" hint="At least 12 characters. You’ll be signed out everywhere else.">
        <Input type="password" required minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
      </Field>
      {error && <Banner tone="bad">{error}</Banner>}
      <Button type="submit" variant="primary" size="lg" block loading={busy} className="mt-1.5">
        {busy ? "Saving" : "Save password"}
      </Button>
    </form>
  );
}
