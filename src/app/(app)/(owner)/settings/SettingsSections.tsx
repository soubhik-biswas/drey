"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { addressHelp, photoTextHelp } from "@/client/hosting-help";
import { api, errorText } from "@/client/api";
import { ROLE_LABEL, formatShortDate, formatWhen } from "@/client/format";
import { TimeZonePicker } from "@/components/TimeZonePicker";
import {
  Badge,
  Banner,
  Button,
  Card,
  CardHeader,
  Checkbox,
  Field,
  InlinePanel,
  Input,
  PageHeader,
  Select,
  StatusDot,
  Switch,
  Table,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
  toast,
} from "@/components/ui";
import { PathText } from "@/components/admin/PathText";
import { CheckRow, SwitchRows, TileIcon } from "@/components/settings/parts";
import { TwoStepPolicy } from "@/components/settings/TwoStepPolicy";
import { EmailLinksSwitch } from "@/components/settings/EmailLinksSwitch";
import { SettingsBodySkeleton } from "./loading";

type Token = { id: number; name: string; role: string; bucket_name: string | null; prefix: string; created_at: number; last_used_at: number | null };
type Area = "load" | "general" | "email" | "sign-in" | "tokens";
type Failure = { area: Area; text: string; retry: () => void };
type Saved = Record<string, any>;

const TOKEN_COLUMNS = "minmax(0,1fr) 220px 170px 96px";
const TOKEN_COLUMNS_PHONE = "minmax(0,1fr) 96px";
const TOKEN_CAN: Record<string, string> = { viewer: "View", uploader: "Add files", editor: "Edit" };

const formFrom = (s: Saved) => ({ dreyName: s.dreyName, timeZone: s.timeZone, sessionDays: s.sessionDays, reminders: s.reminders, passkeys: s.passkeys, mail: s.mail });

export type SettingsSection = "general" | "sign-in" | "two-step" | "email" | "tokens";

const SECTION_TITLE: Record<SettingsSection, string> = { general: "Settings", "sign-in": "Sign-in methods", "two-step": "Two-step policy", email: "Email", tokens: "Access tokens" };

// Each of these was a part of the one long Settings page; old links to them still land in the right place.
const MOVED: Record<string, string> = { "#sign-in": "/settings/sign-in", "#two-step": "/settings/two-step", "#email": "/settings/email", "#tokens": "/settings/tokens" };

type Loaded = { data: any; tokens: Token[]; buckets: { id: number; name: string }[] };

// The last answer, so moving between settings sections shows the form at once while it refreshes.
let last: Loaded | null = null;

export function SettingsSections({ section }: { section: SettingsSection }) {
  const router = useRouter();
  const [data, setData] = useState<any>(() => last?.data ?? null);
  const [form, setForm] = useState<any>(() => (last ? formFrom(last.data.settings) : null));
  const [mailPassword, setMailPassword] = useState("");
  const [tokens, setTokens] = useState<Token[]>(() => last?.tokens ?? []);
  const [buckets, setBuckets] = useState<{ id: number; name: string }[]>(() => last?.buckets ?? []);
  const [retrying, setRetrying] = useState(false);
  const [tokenForm, setTokenForm] = useState({ name: "", role: "uploader", bucket: "", prefix: "" });
  const [newToken, setNewToken] = useState("");
  const [revoking, setRevoking] = useState<Token | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);

  const loadData = async () => {
    const [r, t, b] = await Promise.all([api("/settings"), api<{ tokens: Token[] }>("/tokens"), api<{ buckets: { id: number; name: string }[] }>("/buckets")]);
    last = { data: r, tokens: t.tokens, buckets: b.buckets };
    setData(r);
    setTokens(t.tokens);
    setBuckets(b.buckets);
    return r.settings as Saved;
  };
  const firstLoad = () => {
    loadData()
      .then(
        (saved) => (setFailure(null), setForm(formFrom(saved))),
        (e) => setFailure({ area: "load", text: errorText(e), retry: () => (setRetrying(true), firstLoad()) }),
      )
      .finally(() => setRetrying(false));
  };
  const reload = (keep?: (saved: Saved) => Saved) => {
    loadData().then(
      (saved) => keep && setForm((f: Saved) => ({ ...f, ...keep(saved) })),
      (e) => setFailure({ area: "load", text: errorText(e), retry: () => (setFailure(null), reload(keep)) }),
    );
  };
  useEffect(() => {
    firstLoad();
  }, []);

  useEffect(() => {
    if (section === "general" && MOVED[location.hash]) router.replace(MOVED[location.hash]);
  }, [section, router]);

  // keep picks the saved fields to copy back into the form, so unsaved edits elsewhere survive
  async function run(area: Area, action: string, fn: () => Promise<unknown>, ok: string, keep?: (saved: Saved) => Saved) {
    setFailure(null);
    setBusy(action);
    try {
      await fn();
    } catch (err) {
      setFailure({ area, text: errorText(err), retry: () => void run(area, action, fn, ok, keep) });
      return;
    } finally {
      setBusy(null);
    }
    toast.ok(ok);
    reload(keep);
  }
  const signInFields = (s: Saved) => ({ passkeys: s.passkeys, sessionDays: s.sessionDays });

  const failureFor = (area: Area) =>
    failure?.area === area ? (
      <Banner
        tone="bad"
        className="mb-4"
        action={
          <Button size="sm" type="button" loading={failure.area === "load" && retrying} onClick={failure.retry}>
            Try again
          </Button>
        }
      >
        {failure.text}
      </Banner>
    ) : null;

  if (!data || !form)
    return (
      <>
        <PageHeader title={SECTION_TITLE[section]} description={section === "general" ? "Only you, the owner, see these." : undefined} />
        {failure ? failureFor("load") : <SettingsBodySkeleton section={section} label={section === "tokens" ? "Loading access tokens" : "Loading settings"} />}
      </>
    );

  const env = data.environment;
  const tz = { timeZone: data.settings.timeZone };
  const set = (patch: any) => setForm({ ...form, ...patch });
  const mail = (patch: any) => set({ mail: { ...form.mail, ...patch } });
  const mailUnsaved = !!mailPassword || JSON.stringify(form.mail) !== JSON.stringify(data.settings.mail);

  return (
    <>
      <PageHeader title={SECTION_TITLE[section]} description={section === "general" ? "Only you, the owner, see these." : undefined} />
      {failureFor("load")}

      <div className="flex flex-col gap-4">
        {section === "general" && (
          <>
            <form
              id="general"
              className="scroll-mt-6"
              onSubmit={(e) => {
                e.preventDefault();
                void run(
                  "general",
                  "general",
                  () => api("/settings", { method: "PATCH", body: { dreyName: form.dreyName, timeZone: form.timeZone } }).then(() => router.refresh()),
                  "Saved.",
                  (s) => ({ dreyName: s.dreyName, timeZone: s.timeZone }),
                );
              }}
            >
              <Card as="section" padding="lg">
                <CardHeader title="This Drey" description="What guests see, and the clock Drey keeps." />
                {failureFor("general")}
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Name" hint="Shown to guests in invites and on links.">
                    <Input value={form.dreyName} onChange={(e) => set({ dreyName: e.target.value })} />
                  </Field>
                  <Field label="Time zone" hint="Drey’s clock. Share end times, emails and the activity export use it.">
                    <TimeZonePicker value={form.timeZone} onChange={(timeZone) => set({ timeZone })} zones={data.timeZones} />
                  </Field>
                </div>
                <div className="mt-5 border-t border-line pt-4">
                  <p className="text-small font-semibold text-ink">Address</p>
                  <p className="mt-1 flex flex-wrap items-center gap-2">
                    <PathText path={env.publicUrl} className="text-small text-ink" />
                    {env.publicUrlFromEnv ? (
                      <Badge tone="ok" icon="check">
                        {env.hosting.kind === "host" ? "Set by your host" : "Set on the server"}
                      </Badge>
                    ) : (
                      <Badge tone="warn" icon="warning">Guessed</Badge>
                    )}
                  </p>
                  {env.publicUrlFromEnv ? (
                    <p className="mt-1 text-small text-muted">{addressHelp(env.hosting)}</p>
                  ) : (
                    <Banner tone="warn" className="mt-3" title="Guessed from this request">
                      {env.hosting.kind === "host"
                        ? `Set the address in ${env.hosting.name}, in the setting named DREY_PUBLIC_URL, so links in emails always point to the right place.`
                        : "Set the address on the server, in the setting named DREY_PUBLIC_URL, so links in emails always point to the right place."}
                    </Banner>
                  )}
                </div>
                <div className="mt-5 flex justify-end max-sm:flex-col max-sm:items-stretch">
                  <Button type="submit" loading={busy === "general"}>
                    {busy === "general" ? "Saving" : "Save"}
                  </Button>
                </div>
              </Card>
            </form>

            <Card as="section" padding="lg" id="server" className="scroll-mt-6">
              <CardHeader title="This server" description="Helpers Drey looks for on the machine it runs on." />
              <ul>
                <CheckRow tone={env.thumbnails ? "ok" : "idle"} state={env.thumbnails ? "On" : "Off"} title="Thumbnails" note={env.thumbnails ? undefined : "Turned off with DREY_THUMBNAILS=off."}>
                  <span className="text-small text-muted">{env.thumbnails ? "On" : "Off"}</span>
                </CheckRow>
                <CheckRow tone={env.ffmpeg && env.ffprobe ? "ok" : "warn"} state={env.ffmpeg && env.ffprobe ? "Found" : "Not installed"} title="ffmpeg and ffprobe" note="Video posters and details.">
                  <span className="text-small text-muted">{env.ffmpeg && env.ffprobe ? "Found" : "Not installed"}</span>
                </CheckRow>
                <CheckRow
                  tone={env.pdftoppm && env.pdftotext ? "ok" : "warn"}
                  state={env.pdftoppm && env.pdftotext ? "Found" : "Not installed"}
                  title="pdftoppm and pdftotext"
                  note="PDF thumbnails and search."
                >
                  <span className="text-small text-muted">{env.pdftoppm && env.pdftotext ? "Found" : "Not installed (poppler-utils)"}</span>
                </CheckRow>
                <CheckRow
                  tone={env.tesseract ? "ok" : "warn"}
                  state={env.tesseract ? "Found" : "Not installed"}
                  title="tesseract"
                  note={
                    env.tesseract ? (
                      "Text in photos."
                    ) : (
                      <>
                        Text in photos. {photoTextHelp(env.hosting)} Then tick “Text in photos” in <Link href="/settings/addons">Add-ons</Link>.
                      </>
                    )
                  }
                >
                  <span className="text-small text-muted">{env.tesseract ? "Found" : "Not installed"}</span>
                </CheckRow>
              </ul>
            </Card>
          </>
        )}
        {section === "sign-in" && (
          <Card as="section" padding="lg" id="sign-in" className="scroll-mt-6">
            <CardHeader
              title="Sign-in methods"
              description={
                <>
                  How you and guests prove who they are. You have {data.ownerPasskeys} passkey{data.ownerPasskeys === 1 ? "" : "s"}; add them in <Link href="/account">Your account</Link>.
                </>
              }
            />
            {failureFor("sign-in")}
            <SwitchRows>
              <EmailLinksSwitch key={String(env.mail)} />
              <Switch
                label="Owner must use a passkey"
                description="Face, fingerprint or device PIN."
                checked={form.passkeys.owner}
                disabled={busy === "passkeys"}
                onCheckedChange={(on) => void run("sign-in", "passkeys", () => api("/settings", { method: "PATCH", body: { passkeys: { owner: on } } }), "Saved.", signInFields)}
              />
              <Switch
                label="Guests must use a passkey"
                description="Only once they've added one."
                checked={form.passkeys.guests}
                disabled={busy === "passkeys"}
                onCheckedChange={(on) => void run("sign-in", "passkeys", () => api("/settings", { method: "PATCH", body: { passkeys: { guests: on } } }), "Saved.", signInFields)}
              />
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1 basis-56">
                  <label htmlFor="session-days" className="font-semibold text-ink">
                    Stay signed in for
                  </label>
                  <p className="text-small text-muted">New sign-ins use this.</p>
                </div>
                <Select
                  id="session-days"
                  value={form.sessionDays}
                  disabled={busy === "session"}
                  onChange={(e) => void run("sign-in", "session", () => api("/settings", { method: "PATCH", body: { sessionDays: Number(e.target.value) } }), "Saved. New sign-ins use this.", signInFields)}
                >
                  {[1, 7, 14, 30, 90, 365].map((d) => (
                    <option key={d} value={d}>
                      {d} day{d === 1 ? "" : "s"}
                    </option>
                  ))}
                </Select>
              </div>
            </SwitchRows>
          </Card>
        )}
        {section === "two-step" && <TwoStepPolicy timeZone={data.settings.timeZone} />}
        {section === "email" && (
          <form
            id="email"
            className="scroll-mt-6"
            onSubmit={(e) => {
              e.preventDefault();
              void run(
                "email",
                "email",
                () => api("/settings", { method: "PATCH", body: { mail: { ...form.mail, password: mailPassword || undefined }, reminders: form.reminders } }).then(() => setMailPassword("")),
                "Email settings saved.",
                (s) => ({ mail: s.mail, reminders: s.reminders }),
              );
            }}
          >
            <Card as="section" padding="lg">
              <CardHeader
                title="Sending email"
                description="Used for invites, reset links and share reminders."
                actions={env.mail ? <StatusDot tone="ok" label={<span className="text-small text-muted">Ready to send</span>} /> : <StatusDot tone="idle" label={<span className="text-small text-muted">Not set up</span>} />}
              />
              {env.mailFromEnv && !form.mail.host && (
                <Banner tone="info" className="mb-4">
                  SMTP_URL is set on the server and is used until you fill these in.
                </Banner>
              )}
              {failureFor("email")}
              <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_140px]">
                <Field label="Mail server">
                  <Input inputClassName="font-mono" value={form.mail.host} onChange={(e) => mail({ host: e.target.value })} placeholder="smtp.fastmail.com" />
                </Field>
                <Field label="Port">
                  <Input inputClassName="font-mono" type="number" value={form.mail.port} onChange={(e) => mail({ port: Number(e.target.value) })} />
                </Field>
              </div>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Field label="User">
                  <Input value={form.mail.user} onChange={(e) => mail({ user: e.target.value })} autoComplete="off" />
                </Field>
                <Field label="Password" hint={form.mail.hasPassword ? "Saved. Type a new one to change it." : undefined}>
                  <Input type="password" value={mailPassword} onChange={(e) => setMailPassword(e.target.value)} placeholder={form.mail.hasPassword ? "••••••••" : ""} autoComplete="new-password" />
                </Field>
                <Field label="Send from" className="sm:col-span-2">
                  <Input value={form.mail.from} onChange={(e) => mail({ from: e.target.value })} placeholder="Biswas Family <drive@biswas-family.net>" />
                </Field>
              </div>
              <div className="mt-4 flex flex-col gap-3">
                <Checkbox label="Use TLS from the start (port 465)" checked={form.mail.secure} onCheckedChange={(on) => mail({ secure: on })} />
                <Checkbox label="Remind guests 3 days before their access ends" checked={form.reminders} onCheckedChange={(on) => set({ reminders: on })} />
              </div>
              <div className="mt-5 flex flex-wrap items-center justify-end gap-2 max-sm:flex-col max-sm:items-stretch">
                {(!env.mail || mailUnsaved) && (
                  <p className="mr-auto text-small text-muted max-sm:mr-0">{env.mail ? "Save your changes first. The test uses the saved settings." : "Save a mail server first, then send a test."}</p>
                )}
                <Button
                  type="button"
                  icon="send"
                  disabled={!env.mail || mailUnsaved}
                  loading={busy === "test"}
                  onClick={() => void run("email", "test", () => api("/settings/test-email", { body: {} }), `Test email sent to ${data.owner.email}.`)}
                >
                  {busy === "test" ? "Sending" : "Send a test email"}
                </Button>
                <Button type="submit" loading={busy === "email"}>
                  {busy === "email" ? "Saving" : "Save email settings"}
                </Button>
              </div>
            </Card>
          </form>
        )}
        {section === "tokens" && (
          <Card as="section" padding="lg" id="tokens" className="scroll-mt-6">
            <CardHeader
              title="Access tokens"
              description={
                <>
                  For scripts and the drey CLI. Tokens use the same <span className="font-mono">/api/v1</span> as the app: send them as “Authorization: Bearer …”.
                </>
              }
            />
            {failureFor("tokens")}
            {newToken && (
              <Banner
                tone="ok"
                className="mb-4"
                title="Copy it now. Drey only shows it once."
                onDismiss={() => setNewToken("")}
                action={
                  <Button
                    size="sm"
                    type="button"
                    icon="copy"
                    onClick={() =>
                      navigator.clipboard.writeText(newToken).then(
                        () => toast.ok("Token copied"),
                        () => toast.error("Couldn't copy. Select the token and copy it by hand."),
                      )
                    }
                  >
                    Copy
                  </Button>
                }
              >
                <Input readOnly value={newToken} inputClassName="font-mono" className="mt-2 w-full" aria-label="New token" onFocus={(e) => e.currentTarget.select()} />
              </Banner>
            )}
            {tokens.length > 0 ? (
              <Table label="Access tokens">
                <TableHeader columns={TOKEN_COLUMNS} phoneColumns={TOKEN_COLUMNS_PHONE}>
                  <TableHead>Name</TableHead>
                  <TableHead hideOnPhone>Can</TableHead>
                  <TableHead hideOnPhone>Last used</TableHead>
                  <TableHead align="end" />
                </TableHeader>
                {tokens.map((t) => {
                  const scope = t.bucket_name ? `${t.bucket_name}/${t.prefix}` : "All storage";
                  const used = t.last_used_at ? formatWhen(t.last_used_at, tz) : "Never";
                  const can = TOKEN_CAN[t.role] ?? ROLE_LABEL[t.role] ?? t.role;
                  return (
                    <TableRow key={t.id} columns={TOKEN_COLUMNS} phoneColumns={TOKEN_COLUMNS_PHONE} selected={revoking?.id === t.id}>
                      <TableCell>
                        <span className="flex min-w-0 items-center gap-3">
                          <TileIcon icon="token" />
                          <span className="min-w-0">
                            <span className="block ellipsis font-semibold text-ink">{t.name}</span>
                            <span className="block ellipsis text-caption font-normal text-muted">
                              <span className="md:hidden">
                                {can} · {scope} · {t.last_used_at ? `used ${used}` : "never used"}
                              </span>
                              <span className="max-md:hidden">Made {formatShortDate(t.created_at, tz)}</span>
                            </span>
                          </span>
                        </span>
                      </TableCell>
                      <TableCell hideOnPhone muted>
                        <span className="block ellipsis" title={scope}>
                          {can} · <span className={cn(t.bucket_name && "font-mono text-small")}>{scope}</span>
                        </span>
                      </TableCell>
                      <TableCell hideOnPhone muted>
                        <span className="block ellipsis">{used}</span>
                      </TableCell>
                      <TableCell align="end">
                        <Button size="sm" type="button" variant="ghost" onClick={() => setRevoking(t)}>
                          Revoke
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </Table>
            ) : (
              <p className="rounded-lg border border-dashed border-line-strong px-4 py-5 text-center text-small text-muted">No tokens yet. Make one below for a script or the drey CLI.</p>
            )}

            {revoking && (
              <InlinePanel
                className="mt-4"
                tone="bad"
                title={`Revoke ${revoking.name}?`}
                description="Anything using this token stops working straight away. You can't bring it back; make a new token instead."
                onClose={() => setRevoking(null)}
                footer={
                  <>
                    <Button type="button" variant="ghost" onClick={() => setRevoking(null)}>
                      Keep it
                    </Button>
                    <Button
                      type="button"
                      variant="danger"
                      loading={busy === "revoke"}
                      onClick={() => {
                        const t = revoking;
                        void run("tokens", "revoke", () => api(`/tokens/${t.id}`, { method: "DELETE", body: {} }).then(() => setRevoking(null)), "Token revoked.");
                      }}
                    >
                      Revoke token
                    </Button>
                  </>
                }
              />
            )}

            <form
              className="mt-5 rounded-lg bg-sunken p-4"
              onSubmit={(e) => {
                e.preventDefault();
                void run(
                  "tokens",
                  "token",
                  async () => {
                    const r = await api("/tokens", { body: { ...tokenForm, bucket: tokenForm.bucket ? Number(tokenForm.bucket) : null } });
                    setNewToken(r.token);
                    setTokenForm({ name: "", role: "uploader", bucket: "", prefix: "" });
                  },
                  "Token made.",
                );
              }}
            >
              <h3 className="mb-3 text-body font-semibold text-ink">New token</h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Field label="Name">
                  <Input placeholder="backup-script" value={tokenForm.name} onChange={(e) => setTokenForm({ ...tokenForm, name: e.target.value })} required />
                </Field>
                <Field label="Can">
                  <Select block value={tokenForm.role} onChange={(e) => setTokenForm({ ...tokenForm, role: e.target.value })}>
                    <option value="viewer">Viewer (read only)</option>
                    <option value="uploader">Uploader (add only)</option>
                    <option value="editor">Editor</option>
                  </Select>
                </Field>
                <Field label="Storage">
                  <Select block value={tokenForm.bucket} onChange={(e) => setTokenForm({ ...tokenForm, bucket: e.target.value })}>
                    <option value="">All storage</option>
                    {buckets.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                {tokenForm.bucket && (
                  <Field label="Folder" hint="Leave empty for the whole storage." optional>
                    <Input inputClassName="font-mono" placeholder="Backups/" value={tokenForm.prefix} onChange={(e) => setTokenForm({ ...tokenForm, prefix: e.target.value })} />
                  </Field>
                )}
              </div>
              <div className="mt-4 flex justify-end max-sm:flex-col max-sm:items-stretch">
                <Button type="submit" icon="plus" loading={busy === "token"}>
                  {busy === "token" ? "Making token" : "Make token"}
                </Button>
              </div>
            </form>
          </Card>
        )}
      </div>
    </>
  );
}
