"use client";

import { useState } from "react";
import { api, errorText } from "@/client/api";
import { fileHref, folderHref } from "@/client/format";
import { Banner, Button, Field, Input } from "@/components/ui";
import { PasswordInput } from "@/components/setup/WizardChrome";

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
    <form onSubmit={submit} className="mt-[18px] flex flex-col gap-3" aria-labelledby="invite-form-title">
      <h2 id="invite-form-title" className="sr-only">
        Set up your guest account
      </h2>
      <Field label="Your name">
        <Input required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
      </Field>
      <Field label="Email" hint="This invitation is for this email address.">
        <Input type="email" value={email} readOnly autoComplete="username" />
      </Field>
      <Field label="Choose a password" hint="At least 12 characters.">
        <PasswordInput required minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
      </Field>
      {error && <Banner tone="bad">{error}</Banner>}
      <Button type="submit" variant="primary" size="lg" block loading={busy} className="mt-1.5">
        {busy ? "Opening" : "Accept and open"}
      </Button>
    </form>
  );
}
