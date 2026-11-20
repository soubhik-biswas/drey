"use client";

import { useEffect, useState } from "react";
import { startRegistration } from "@simplewebauthn/browser";
import { api, errorText } from "@/client/api";
import { formatDay, formatRelative, ROLE_LABEL } from "@/client/format";
import {
  Avatar,
  Banner,
  Button,
  Card,
  CardHeader,
  DensityControl,
  Field,
  Icon,
  Input,
  PageHeader,
  Skeleton,
  ThemeControl,
  toast,
  type IconName,
} from "@/components/ui";
import { InstallApp } from "@/components/auth/InstallApp";

type Passkey = { id: string; name: string | null; createdAt: number; lastUsedAt: number | null };
type Section = "profile" | "password" | "passkeys";

function MethodIcon({ name }: { name: IconName }) {
  return (
    <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-[9px] bg-sunken text-muted">
      <Icon name={name} size={18} />
    </span>
  );
}

export default function AccountPage() {
  const [me, setMe] = useState<{ name: string; email: string; role: string } | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState({ current: "", next: "" });
  const [passkeys, setPasskeys] = useState<Passkey[]>([]);
  const [keyName, setKeyName] = useState("");
  const [error, setError] = useState<{ where: Section; tag: string; text: string } | null>(null);
  const [busy, setBusy] = useState<string>("");
  const [editing, setEditing] = useState<"" | "profile" | "password">("");

  useEffect(() => {
    api("/state").then((s) => {
      setMe(s.me);
      setName(s.me?.name ?? "");
      setEmail(s.me?.email ?? "");
    });
    api<{ passkeys: Passkey[] }>("/me/passkeys").then((r) => setPasskeys(r.passkeys));
  }, []);

  async function run(where: Section, tag: string, fn: () => Promise<unknown>, ok: string) {
    setError(null);
    setBusy(tag);
    try {
      await fn();
      toast.ok(ok);
      return true;
    } catch (e) {
      setError({ where, tag, text: errorText(e) });
      return false;
    } finally {
      setBusy("");
    }
  }

  async function addPasskey() {
    await run(
      "passkeys",
      "add",
      async () => {
        const { challengeId, options } = await api("/auth/passkey/register-options", { body: {} });
        const response = await startRegistration({ optionsJSON: options });
        const r = await api<{ passkeys: Passkey[] }>("/auth/passkey/register", { body: { challengeId, response, name: keyName || "Passkey" } });
        setPasskeys(r.passkeys);
        setKeyName("");
      },
      "Passkey added.",
    );
  }

  const errorFor = (where: Section) => (error?.where === where ? error.text : "");

  if (!me)
    return (
      <div aria-busy="true">
        <span className="sr-only" role="status">
          Loading your account
        </span>
        <Skeleton className="mb-5 h-9 w-48" />
        <div className="grid gap-5 lg:grid-cols-2">
          <Skeleton className="h-64 rounded-lg" />
          <Skeleton className="h-40 rounded-lg" />
        </div>
      </div>
    );

  const isOwner = me.role === "owner";
  const cancelEdit = () => {
    setName(me.name);
    setEmail(me.email);
    setPw({ current: "", next: "" });
    setEditing("");
    setError(null);
  };

  return (
    <>
      <PageHeader title="My account" description="Your profile, how you sign in, and how Drey looks for you." />
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div className="flex flex-col gap-5">
          <Card as="section" aria-labelledby="signin-title">
            <CardHeader title={<span id="signin-title">Sign-in methods</span>} />

            <div className="flex items-center gap-3 border-t border-line py-3">
              <MethodIcon name="passkey" />
              <div className="min-w-0 flex-1">
                <p className="ellipsis font-semibold text-ink">Passkeys · {passkeys.length}</p>
                <p className="text-small text-muted">Fingerprint, face or device PIN instead of a password.</p>
              </div>
            </div>
            {passkeys.length > 0 && (
              <ul className="mb-3 rounded-md border border-line">
                {passkeys.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 border-t border-line px-3 py-2.5 first:border-t-0">
                    <div className="min-w-0 flex-1">
                      <p className="ellipsis text-body font-medium text-ink">{p.name || "Passkey"}</p>
                      <p className="text-small text-muted">
                        Added {formatDay(p.createdAt)} · {p.lastUsedAt ? `last used ${formatRelative(p.lastUsedAt)}` : "never used yet"}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      type="button"
                      loading={busy === `remove:${p.id}`}
                      disabled={!!busy}
                      onClick={() =>
                        run(
                          "passkeys",
                          `remove:${p.id}`,
                          () => api<{ passkeys: Passkey[] }>(`/me/passkeys/${encodeURIComponent(p.id)}`, { method: "DELETE", body: {} }).then((r) => setPasskeys(r.passkeys)),
                          "Passkey removed.",
                        )
                      }
                    >
                      Remove<span className="sr-only"> {p.name || "Passkey"}</span>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap items-end gap-2 pb-3">
              <Field label="Name for a new passkey" optional className="min-w-[180px] flex-1">
                <Input placeholder="Like “MacBook”" value={keyName} onChange={(e) => setKeyName(e.target.value)} />
              </Field>
              <Button variant="primary" icon="plus" type="button" onClick={addPasskey} loading={busy === "add"} disabled={!!busy} className="max-sm:w-full">
                Add passkey
              </Button>
            </div>
            {errorFor("passkeys") && (
              <Banner
                tone="bad"
                className="mb-3"
                action={
                  error?.tag === "add" && (
                    <Button size="sm" type="button" onClick={addPasskey}>
                      Try again
                    </Button>
                  )
                }
              >
                {errorFor("passkeys")}
              </Banner>
            )}
            <p className="pb-3 text-small text-muted">Passkeys need the address Drey runs at (HTTPS, or localhost).</p>

            <div className="flex items-center gap-3 border-t border-line pt-3">
              <MethodIcon name="key-lock" />
              <div className="min-w-0 flex-1">
                <p className="ellipsis font-semibold text-ink">Password</p>
                <p className="text-small text-muted">At least 12 characters.</p>
              </div>
              {editing !== "password" && (
                <Button size="sm" type="button" onClick={() => setEditing("password")}>
                  Change
                </Button>
              )}
            </div>
            {editing === "password" && (
              <form
                id="password-form"
                className="mt-3 flex flex-col gap-3 rounded-md border border-line bg-paper p-4 motion-safe:animate-rise-in"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const done = await run(
                    "password",
                    "password",
                    () => api("/me", { method: "PATCH", body: { currentPassword: pw.current, newPassword: pw.next } }).then(() => setPw({ current: "", next: "" })),
                    "Password changed. Other devices were signed out.",
                  );
                  if (done) setEditing("");
                }}
              >
                <Field label="Current password">
                  <Input autoFocus type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required autoComplete="current-password" />
                </Field>
                <Field label="New password" hint="Other devices will be signed out.">
                  <Input type="password" minLength={12} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required autoComplete="new-password" />
                </Field>
                {errorFor("password") && <Banner tone="bad">{errorFor("password")}</Banner>}
                <div className="flex flex-wrap justify-end gap-2 max-sm:flex-col-reverse">
                  <Button type="button" variant="ghost" onClick={cancelEdit} className="max-sm:w-full">
                    Cancel
                  </Button>
                  <Button type="submit" loading={busy === "password"} className="max-sm:w-full">
                    Change password
                  </Button>
                </div>
              </form>
            )}
          </Card>

          <Card as="section" aria-labelledby="theme-title">
            <CardHeader title={<span id="theme-title">Theme</span>} description="Just for you, on this device." />
            <ThemeControl />
          </Card>

          <Card as="section" aria-labelledby="density-title">
            <CardHeader title={<span id="density-title">Density</span>} description="How tightly lists are packed." />
            <DensityControl />
          </Card>
        </div>

        <div className="flex flex-col gap-5">
          <Card as="section" aria-labelledby="profile-title">
            <CardHeader title={<span id="profile-title">Profile</span>} />
            <div className="flex items-center gap-4">
              <Avatar name={me.name || me.email} seed={me.email} size="xl" decorative />
              <div className="min-w-0 flex-1">
                <p className="ellipsis text-body-lg font-semibold text-ink">{me.name}</p>
                <p className="ellipsis text-small text-muted">
                  {me.email} · {isOwner ? ROLE_LABEL.owner : "Guest"}
                </p>
              </div>
              {editing !== "profile" && (
                <Button size="sm" type="button" onClick={() => setEditing("profile")}>
                  Edit
                </Button>
              )}
            </div>
            {editing === "profile" && (
              <form
                id="profile-form"
                className="mt-4 flex flex-col gap-3 border-t border-line pt-4 motion-safe:animate-rise-in"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const done = await run("profile", "profile", () => api("/me", { method: "PATCH", body: isOwner ? { name, email } : { name } }), "Saved.");
                  if (done) {
                    setMe({ ...me, name, email: isOwner ? email : me.email });
                    setEditing("");
                  }
                }}
              >
                <Field label="Name">
                  <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" />
                </Field>
                <Field label="Email" hint={isOwner ? undefined : "Your invite set this email. Ask the owner to change it."}>
                  <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} readOnly={!isOwner} autoComplete="email" />
                </Field>
                {errorFor("profile") && <Banner tone="bad">{errorFor("profile")}</Banner>}
                <div className="flex flex-wrap justify-end gap-2 max-sm:flex-col-reverse">
                  <Button type="button" variant="ghost" onClick={cancelEdit} className="max-sm:w-full">
                    Cancel
                  </Button>
                  <Button type="submit" loading={busy === "profile"} className="max-sm:w-full">
                    Save profile
                  </Button>
                </div>
              </form>
            )}
          </Card>

          <InstallApp />
        </div>
      </div>
    </>
  );
}
