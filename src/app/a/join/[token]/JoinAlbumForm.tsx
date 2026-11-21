"use client";

import { useState } from "react";
import { api, ApiError, errorText } from "@/client/api";
import { Banner, Button, Field, Input } from "@/components/ui";

export function JoinAlbumForm({ token, email }: { token: string; email: string }) {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<{ text: string; exists: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ albumId: number }>(`/album-invites/${encodeURIComponent(token)}/accept`, { body: { name, password } });
      location.href = `/albums/${r.albumId}`;
    } catch (err) {
      setError({ text: errorText(err), exists: err instanceof ApiError && err.code === "exists" });
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-[18px] flex flex-col gap-3" aria-labelledby="join-album-title">
      <h2 id="join-album-title" className="sr-only">
        Set up your guest account
      </h2>
      <Field label="Your name" hint="People in the album see it next to photos you add.">
        <Input required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={120} />
      </Field>
      <Field label="Email" hint="Your invitation was sent here.">
        <Input type="email" value={email} readOnly autoComplete="username" />
      </Field>
      <Field label="Choose a password" hint="At least 12 characters.">
        <Input type="password" required minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
      </Field>
      {error && (
        <Banner
          tone="bad"
          action={
            error.exists ? (
              <Button size="sm" href={`/signin?next=${encodeURIComponent("/albums")}`}>
                Sign in instead
              </Button>
            ) : undefined
          }
        >
          {error.text}
        </Banner>
      )}
      <Button type="submit" variant="primary" size="lg" block loading={busy} className="mt-1.5">
        {busy ? "Opening" : "Accept and open the album"}
      </Button>
    </form>
  );
}
