"use client";

import { useState } from "react";
import { api, errorText } from "@/client/api";
import { Banner, Button, Field, Input } from "@/components/ui";

export function ResetForm({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api(`/reset/${token}`, { body: { password } });
      location.href = "/";
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }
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
