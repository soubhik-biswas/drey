"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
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
  cn,
  type IconName,
} from "@/components/ui";
import { InstallApp } from "@/components/auth/InstallApp";
import { Devices } from "@/components/account/Devices";
import { TwoStepCard } from "@/components/account/TwoStepCard";
import { NotificationPrefs } from "@/components/notifications/NotificationPrefs";

type Me = { name: string; email: string; role: string };
type Passkey = { id: string; name: string | null; createdAt: number; lastUsedAt: number | null };
type Section = "profile" | "password" | "passkeys";
type Editing = "" | "profile" | "password" | "passkey-add" | "passkey-manage";

const panel = "mt-3 flex flex-col gap-3 rounded-md border border-line bg-paper p-4 motion-safe:animate-rise-in";
const formActions = "flex flex-wrap justify-end gap-2 max-sm:flex-col";

function MethodIcon({ name }: { name: IconName }) {
  return (
    <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-[9px] bg-sunken text-muted">
      <Icon name={name} size={18} />
    </span>
  );
}

export default function AccountPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [dreyName, setDreyName] = useState("Drey");
  const [loadError, setLoadError] = useState("");
  const [signedOut, setSignedOut] = useState(false);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState({ current: "", next: "" });
  const [passkeys, setPasskeys] = useState<Passkey[] | null>(null);
  const [passkeysError, setPasskeysError] = useState("");
  const [keyName, setKeyName] = useState("");
  const [error, setError] = useState<{ where: Section; tag: string; text: string } | null>(null);
  const [busy, setBusy] = useState<string>("");
  const [editing, setEditing] = useState<Editing>("");
  const router = useRouter();
  const editBtn = useRef<HTMLButtonElement>(null);
  const changeBtn = useRef<HTMLButtonElement>(null);
  const manageBtn = useRef<HTMLButtonElement>(null);
  const addKeyBtn = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<Editing>("");

  // The Edit, Change and passkey buttons unmount while their form is open, so focus goes back once it closes.
  useEffect(() => {
    const from = returnTo.current;
    if (editing || !from) return;
    returnTo.current = "";
    const target = from === "profile" ? editBtn : from === "password" ? changeBtn : from === "passkey-manage" ? manageBtn : addKeyBtn;
    (target.current ?? addKeyBtn.current)?.focus();
  }, [editing]);

  const closeEdit = (from: Editing) => {
    returnTo.current = from;
    setEditing("");
  };

  const loadPasskeys = useCallback(async () => {
    setPasskeysError("");
    try {
      const r = await api<{ passkeys: Passkey[] }>("/me/passkeys");
      setPasskeys(r.passkeys);
    } catch (e) {
      setPasskeys(null);
      setPasskeysError(errorText(e));
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    setSignedOut(false);
    loadPasskeys();
    try {
      const s = await api<{ me: Me | null; dreyName?: string }>("/state");
      if (!s.me) {
        setSignedOut(true);
        setLoadError("You’re signed out. Sign in again to see your account.");
      } else {
        setMe(s.me);
        setDreyName(s.dreyName ?? "Drey");
        setName(s.me.name);
        setEmail(s.me.email);
      }
    } catch (e) {
      setLoadError(errorText(e));
    }
    setLoading(false);
  }, [loadPasskeys]);

  useEffect(() => {
    load();
  }, [load]);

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
    const done = await run(
      "passkeys",
      "add",
      async () => {
        const { challengeId, options } = await api("/auth/passkey/register-options", { body: {} });
        const response = await startRegistration({ optionsJSON: options });
        const r = await api<{ passkeys: Passkey[] }>("/auth/passkey/register", { body: { challengeId, response, name: keyName.trim() || "Passkey" } });
        setPasskeys(r.passkeys);
        setKeyName("");
      },
      "Passkey added.",
    );
    if (done) closeEdit("passkey-add");
  }

  async function removePasskey(p: Passkey) {
    await run(
      "passkeys",
      `remove:${p.id}`,
      async () => {
        const r = await api<{ passkeys: Passkey[] }>(`/me/passkeys/${encodeURIComponent(p.id)}`, { method: "DELETE", body: {} });
        setPasskeys(r.passkeys);
        if (r.passkeys.length === 0) closeEdit("passkey-manage");
      },
      "Passkey removed.",
    );
  }

  const errorFor = (where: Section) => (error?.where === where ? error.text : "");

  if (!me) {
    if (loadError && !loading)
      return (
        <>
          <PageHeader title="My account" description="Your profile, how you sign in, and how Drey looks for you." />
          <Banner
            tone="bad"
            title="Couldn't load your account"
            action={
              signedOut ? (
                <Button size="sm" href="/signin?next=/account">
                  Sign in
                </Button>
              ) : (
                <Button size="sm" type="button" onClick={load}>
                  Try again
                </Button>
              )
            }
          >
            {loadError}
          </Banner>
        </>
      );
    return (
      <div aria-busy="true">
        <span className="sr-only" role="status">
          Loading your account
        </span>
        <Skeleton className="mb-5 h-9 w-48" />
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <Skeleton className="h-64 rounded-lg" />
          <Skeleton className="h-40 rounded-lg" />
        </div>
      </div>
    );
  }

  const isOwner = me.role === "owner";
  const open = (next: Editing) => {
    setError(null);
    setEditing(next);
  };
  const cancelEdit = () => {
    setName(me.name);
    setEmail(me.email);
    setPw({ current: "", next: "" });
    setKeyName("");
    closeEdit(editing);
    setError(null);
  };
  const passkeyNote =
    passkeys === null
      ? passkeysError
        ? "Couldn't check your passkeys."
        : "Checking your passkeys…"
      : passkeys.length === 0
        ? "None yet. Use your fingerprint, face or device PIN instead of a password."
        : passkeys.map((p) => p.name || "Passkey").join(", ");

  return (
    <>
      <PageHeader title="My account" description="Your profile, how you sign in, and how Drey looks for you." />
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
          <Card as="section" aria-labelledby="signin-title">
            <CardHeader title={<span id="signin-title">Sign-in methods</span>} />

            <div className="flex items-center gap-3 border-t border-line py-3">
              <MethodIcon name="passkey" />
              <div className="min-w-0 flex-1">
                <p className="ellipsis font-semibold text-ink">{passkeys ? `Passkeys · ${passkeys.length}` : "Passkeys"}</p>
                <p className="ellipsis text-small text-muted" title={passkeys?.length ? passkeyNote : undefined}>
                  {passkeyNote}
                </p>
              </div>
              {passkeys && editing !== "passkey-add" && editing !== "passkey-manage" && (
                <div className="flex shrink-0 gap-2">
                  {passkeys.length > 0 && (
                    <Button ref={manageBtn} size="sm" variant="ghost" type="button" onClick={() => open("passkey-manage")}>
                      Manage
                    </Button>
                  )}
                  <Button ref={addKeyBtn} size="sm" type="button" onClick={() => open("passkey-add")}>
                    Add passkey
                  </Button>
                </div>
              )}
            </div>
            {passkeysError && (
              <Banner
                tone="bad"
                className="mb-3"
                action={
                  <Button size="sm" type="button" onClick={loadPasskeys}>
                    Try again
                  </Button>
                }
              >
                {passkeysError}
              </Banner>
            )}
            {editing === "passkey-add" && (
              <form
                className={cn(panel, "mb-3")}
                onSubmit={(e) => {
                  e.preventDefault();
                  addPasskey();
                }}
              >
                <Field label="Name for this passkey" optional hint="Passkeys need the address Drey runs at (HTTPS, or localhost).">
                  <Input autoFocus placeholder="Like “MacBook”" value={keyName} onChange={(e) => setKeyName(e.target.value)} />
                </Field>
                {errorFor("passkeys") && <Banner tone="bad">{errorFor("passkeys")}</Banner>}
                <div className={formActions}>
                  <Button type="button" variant="ghost" onClick={cancelEdit} className="max-sm:w-full">
                    Cancel
                  </Button>
                  <Button type="submit" icon="plus" loading={busy === "add"} disabled={!!busy} className="max-sm:w-full">
                    {errorFor("passkeys") ? "Try again" : "Add passkey"}
                  </Button>
                </div>
              </form>
            )}
            {editing === "passkey-manage" && passkeys && (
              <div className={cn(panel, "mb-3")}>
                <ul className="rounded-md border border-line bg-surface">
                  {passkeys.map((p) => (
                    <li key={p.id} className="flex items-center gap-3 border-t border-line px-3 py-2.5 first:border-t-0">
                      <div className="min-w-0 flex-1">
                        <p className="ellipsis text-body font-medium text-ink">{p.name || "Passkey"}</p>
                        <p className="text-small text-muted">
                          Added {formatDay(p.createdAt)} · {p.lastUsedAt ? `last used ${formatRelative(p.lastUsedAt)}` : "never used yet"}
                        </p>
                      </div>
                      <Button size="sm" variant="ghost" type="button" loading={busy === `remove:${p.id}`} disabled={!!busy} onClick={() => removePasskey(p)}>
                        Remove<span className="sr-only"> {p.name || "Passkey"}</span>
                      </Button>
                    </li>
                  ))}
                </ul>
                {errorFor("passkeys") && <Banner tone="bad">{errorFor("passkeys")}</Banner>}
                <div className={formActions}>
                  <Button type="button" onClick={cancelEdit} className="max-sm:w-full">
                    Done
                  </Button>
                </div>
              </div>
            )}

            <div className="flex items-center gap-3 border-t border-line pt-3">
              <MethodIcon name="key-lock" />
              <div className="min-w-0 flex-1">
                <p className="ellipsis font-semibold text-ink">Password</p>
                <p className="text-small text-muted">At least 12 characters.</p>
              </div>
              {editing !== "password" && (
                <Button ref={changeBtn} size="sm" type="button" onClick={() => open("password")}>
                  Change
                </Button>
              )}
            </div>
            {editing === "password" && (
              <form
                id="password-form"
                className={panel}
                onSubmit={async (e) => {
                  e.preventDefault();
                  const done = await run(
                    "password",
                    "password",
                    () => api("/me", { method: "PATCH", body: { currentPassword: pw.current, newPassword: pw.next } }).then(() => setPw({ current: "", next: "" })),
                    "Password changed. Other devices were signed out.",
                  );
                  if (done) closeEdit("password");
                }}
              >
                <Field label="Current password">
                  <Input autoFocus type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required autoComplete="current-password" />
                </Field>
                <Field label="New password" hint="Other devices will be signed out.">
                  <Input type="password" minLength={12} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required autoComplete="new-password" />
                </Field>
                {errorFor("password") && <Banner tone="bad">{errorFor("password")}</Banner>}
                <div className={formActions}>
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
                  <Button ref={editBtn} size="sm" type="button" onClick={() => open("profile")}>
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
                      closeEdit("profile");
                      router.refresh();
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
                  <div className={formActions}>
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

        <TwoStepCard email={me.email} dreyName={dreyName} />

        <NotificationPrefs />

        <Devices />

        <Card as="section" aria-labelledby="theme-title">
          <CardHeader title={<span id="theme-title">Theme</span>} description="Just for you, on this device." />
          <ThemeControl className="max-w-[720px] [&>[role=radiogroup]]:grid [&>[role=radiogroup]]:gap-3 sm:[&>[role=radiogroup]]:grid-cols-3" />
        </Card>

        <Card as="section" aria-labelledby="density-title">
          <CardHeader title={<span id="density-title">Density</span>} description="How tightly lists are packed." />
          <DensityControl className="max-w-[480px]" />
        </Card>
      </div>
    </>
  );
}
