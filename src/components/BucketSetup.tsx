"use client";

import { useEffect, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { riseIn } from "@/client/motion";
import { Banner, Button, cn, Field, FileIcon, Icon, Input, ListSkeleton, LoadingRegion, Progress, RadioGroup, Select, Skeleton, Spinner, type FileKind, type IconName } from "@/components/ui";
import { ActionBar, PasswordInput, StepHeading } from "@/components/setup/WizardChrome";
import { BEFORE_YOU_START } from "@/lib/iam-policy";
import { parseR2Address, r2Address, R2_REGION, type Provider } from "@/lib/r2";

type Region = { id: string; name: string };
export type Check = { id: string; label: string; status: "pass" | "fail" | "warn"; detail: string; fix?: "cors" | "versioning" };
type Layout = "page" | "panel";
type Auth = "key" | "role";
export type ConnectedStorage = { id: number; name: string; region?: string; auth?: Auth; provider?: Provider; endpoint?: string | null };
export type ConnectDraft = { provider: Provider; auth: Auth; name: string; region: string; endpoint: string; accessKeyId: string; secretAccessKey: string };

const PROVIDER_OPTIONS: { value: Provider; label: string; description: string }[] = [
  { value: "aws", label: "Amazon S3", description: "A bucket in your Amazon Web Services account." },
  { value: "r2", label: "Cloudflare R2", description: "A bucket in your Cloudflare account. Sending files out is free." },
];

const AUTH_OPTIONS: { value: Auth; label: string; description: string }[] = [
  { value: "key", label: "Sign-in ID and secret", description: "From an Amazon user made for Drey. Stored encrypted on this server." },
  { value: "role", label: "This server's own role", description: "When Drey runs on Amazon EC2 or ECS, it signs in by itself." },
];

type TestResult = { ok: boolean; error?: string; sample?: number; more?: boolean };
type RegionResult = { region: string | null; regionName: string | null; missing: boolean };
type RegionMode = "auto" | "found" | "pick";

const STORAGE_NAME = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const BAD_ADDRESS = "Paste the address under S3 API on the bucket's Settings page. It looks like https://…r2.cloudflarestorage.com/your-bucket.";

function TheirName({ provider, children }: { provider: Provider; children: React.ReactNode }) {
  return (
    <span className="font-normal text-muted">
      {" "}
      · {provider === "r2" ? "Cloudflare" : "Amazon"} calls it “{children}”
    </span>
  );
}

export function BucketConnectForm({
  onConnected,
  onDisconnected,
  existing,
  initial,
  layout = "panel",
}: {
  onConnected: (storage: ConnectedStorage, draft: ConnectDraft) => void;
  onDisconnected?: () => void;
  existing?: ConnectedStorage | null;
  initial?: Partial<ConnectDraft>;
  layout?: Layout;
}) {
  const [regions, setRegions] = useState<Region[] | null>(null);
  const [regionsError, setRegionsError] = useState("");
  const [regionsAttempt, setRegionsAttempt] = useState(0);
  const [form, setForm] = useState<ConnectDraft>(() => {
    const provider = initial?.provider ?? existing?.provider ?? "aws";
    return {
      provider,
      auth: initial?.auth ?? existing?.auth ?? "key",
      name: initial?.name ?? existing?.name ?? "",
      region: provider === "aws" ? (initial?.region ?? existing?.region ?? "") : "",
      endpoint: initial?.endpoint ?? existing?.endpoint ?? "",
      accessKeyId: initial?.accessKeyId ?? "",
      secretAccessKey: initial?.secretAccessKey ?? "",
    };
  });
  const [address, setAddress] = useState(() => (form.provider === "r2" && form.endpoint && form.name ? r2Address(form.endpoint, form.name) : ""));
  const [addressLeft, setAddressLeft] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState<"test" | "connect" | null>(null);
  const [regionMode, setRegionMode] = useState<RegionMode>(form.region ? "found" : "auto");
  const [regionNote, setRegionNote] = useState("");
  const [looking, setLooking] = useState(false);
  const lookedUp = useRef(form.region ? form.name : "");
  const page = layout === "page";
  const reenterSecret = !!existing && !initial?.secretAccessKey;
  const r2 = form.provider === "r2";
  const parsed = r2 ? parseR2Address(address) : null;
  const filled = r2 ? !!address.trim() : !!form.name;

  useEffect(() => {
    let stop = false;
    api<{ regions: Region[] }>("/regions").then(
      (r) => !stop && setRegions(r.regions),
      (err) => !stop && setRegionsError(errorText(err)),
    );
    return () => {
      stop = true;
    };
  }, [regionsAttempt]);

  function retryRegions() {
    setRegionsError("");
    setRegionsAttempt((a) => a + 1);
  }

  const set = (k: keyof ConnectDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  function pickProvider(provider: Provider) {
    setStatus(null);
    setForm({ ...form, provider });
  }

  // Finds where the storage lives from its name, so the region only has to be picked when that fails.
  async function findRegion(): Promise<string> {
    const name = form.name.trim();
    if (regionMode === "pick" && lookedUp.current === name) return form.region;
    if (lookedUp.current === name && form.region) return form.region;
    if (!STORAGE_NAME.test(name)) return form.region;
    setLooking(true);
    try {
      const r = await api<RegionResult>("/buckets/region", { body: { name } });
      lookedUp.current = name;
      if (r.region) {
        setForm((f) => ({ ...f, region: r.region! }));
        setRegionMode("found");
        setRegionNote("");
        return r.region;
      }
      setRegionNote(r.missing ? "Amazon has no storage with this name. Check the spelling, or pick where it lives." : "Drey couldn’t find where this storage lives. Pick it here.");
    } catch {
      lookedUp.current = name;
      setRegionNote("Drey couldn’t find where this storage lives. Pick it here.");
    } finally {
      setLooking(false);
    }
    setForm((f) => ({ ...f, region: "" }));
    setRegionMode("pick");
    return "";
  }

  async function draft(): Promise<ConnectDraft | null> {
    if (r2) {
      if (parsed) return { ...form, auth: "key", name: parsed.name, endpoint: parsed.endpoint, region: R2_REGION };
      setAddressLeft(true);
      setStatus({ kind: "error", text: BAD_ADDRESS });
      return null;
    }
    const region = await findRegion();
    if (region) return { ...form, endpoint: "", region };
    setStatus({ kind: "error", text: "Pick where your storage lives, then try again." });
    return null;
  }

  async function test() {
    setBusy("test");
    setStatus(null);
    try {
      const body = await draft();
      if (!body) return;
      const r = await api<TestResult>("/buckets/test", { body });
      setStatus(
        r.ok
          ? { kind: "ok", text: `Found ${r.more ? `more than ${r.sample?.toLocaleString("en-GB")}` : r.sample?.toLocaleString("en-GB")} files already in ${body.name}.` }
          : { kind: "error", text: r.error ?? "Couldn't connect." },
      );
    } catch (err) {
      setStatus({ kind: "error", text: errorText(err) });
    } finally {
      setBusy(null);
    }
  }

  // Going back to this step edits the connection already made instead of adding a second one.
  async function save(body: ConnectDraft): Promise<ConnectedStorage | null> {
    if (!existing) return (await api<{ bucket: ConnectedStorage }>("/buckets", { body })).bucket;
    if (body.name.trim() === existing.name) return (await api<{ bucket: ConnectedStorage }>(`/buckets/${existing.id}`, { method: "PATCH", body })).bucket;
    const t = await api<TestResult>("/buckets/test", { body });
    if (!t.ok) {
      setStatus({ kind: "error", text: t.error ?? "Couldn't connect." });
      return null;
    }
    await api(`/buckets/${existing.id}`, { method: "DELETE", body: { confirm: existing.name } });
    onDisconnected?.();
    return (await api<{ bucket: ConnectedStorage }>("/buckets", { body })).bucket;
  }

  async function connect(e: React.FormEvent) {
    e.preventDefault();
    setBusy("connect");
    setStatus(null);
    try {
      const body = await draft();
      if (!body) return;
      const storage = await save(body);
      if (storage) onConnected(storage, body);
    } catch (err) {
      setStatus({ kind: "error", text: errorText(err) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <form onSubmit={connect}>
      <div className="flex flex-col gap-4">
        <RadioGroup<Provider> label="Where are your files kept?" variant="cards" name="provider" options={PROVIDER_OPTIONS} value={form.provider} onValueChange={pickProvider} />
        {r2 ? (
          <Field
            label={
              <>
                Bucket address<TheirName provider="r2">S3 API</TheirName>
              </>
            }
            hint={
              parsed ? (
                <>
                  Storage name: <span className="font-mono text-ink">{parsed.name}</span>
                </>
              ) : (
                "In Cloudflare, open R2, then your bucket, then Settings. Copy the address under S3 API."
              )
            }
            error={addressLeft && address.trim() && !parsed ? BAD_ADDRESS : undefined}
          >
            <Input
              inputClassName="font-mono"
              required
              inputMode="url"
              placeholder="https://…r2.cloudflarestorage.com/your-bucket"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              onBlur={() => setAddressLeft(true)}
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
            />
          </Field>
        ) : (
          <>
            <RadioGroup<Auth>
              label="How should Drey sign in to Amazon?"
              variant="cards"
              name="auth"
              options={AUTH_OPTIONS}
              value={form.auth}
              onValueChange={(v) => setForm({ ...form, auth: v })}
            />
            <Field
              label={
                <>
                  Storage name<TheirName provider="aws">Bucket name</TheirName>
                </>
              }
              hint="The name you gave it in Amazon S3."
            >
              <Input
                inputClassName="font-mono"
                required
                value={form.name}
                onChange={set("name")}
                onBlur={() => void findRegion()}
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
              />
            </Field>
            {regionMode === "pick" ? (
              <Field
                label={
                  <>
                    Where it lives<TheirName provider="aws">AWS Region</TheirName>
                  </>
                }
                hint={regionNote || "The region you picked in Amazon."}
                error={regionsError ? "Couldn't load the list of regions." : undefined}
                fix={
                  <Button type="button" size="sm" variant="ghost" icon="refresh" onClick={retryRegions}>
                    Try again
                  </Button>
                }
              >
                <Select block required value={form.region} onChange={set("region")}>
                  <option value="">Pick a region</option>
                  {(regions ?? []).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} · {r.id}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : (
              <p className="flex min-h-11 flex-wrap items-center gap-x-2 text-small text-muted" aria-live="polite">
                {looking ? (
                  <>
                    <Spinner size={16} />
                    Finding where this storage lives
                  </>
                ) : regionMode === "found" ? (
                  <>
                    <span>
                      Where it lives: <span className="font-semibold text-ink">{regions?.find((r) => r.id === form.region)?.name ?? form.region}</span>{" "}
                      <span className="font-mono">({form.region})</span>
                    </span>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setRegionMode("pick")}>
                      Change
                    </Button>
                  </>
                ) : (
                  "Drey finds where your storage lives from its name."
                )}
              </p>
            )}
          </>
        )}
        {(r2 || form.auth === "key") && (
          <>
            <Field
              label={
                <>
                  Sign-in ID<TheirName provider={form.provider}>{r2 ? "Access Key ID" : "Access key ID"}</TheirName>
                </>
              }
              hint={r2 ? "From an R2 API token made for Drey." : "It starts with AKIA."}
            >
              <Input inputClassName="font-mono" required value={form.accessKeyId} onChange={set("accessKeyId")} autoComplete="off" autoCapitalize="off" spellCheck={false} />
            </Field>
            <Field
              label={
                <>
                  Sign-in secret<TheirName provider={form.provider}>{r2 ? "Secret Access Key" : "Secret access key"}</TheirName>
                </>
              }
              hint={
                reenterSecret
                  ? "Drey never shows a saved secret, so enter it again to save changes."
                  : `Not your ${r2 ? "Cloudflare" : "Amazon"} password. Stored encrypted on this server.`
              }
            >
              <PasswordInput required value={form.secretAccessKey} onChange={set("secretAccessKey")} autoComplete="off" spellCheck={false} />
            </Field>
            <details className="rounded-md border border-line bg-surface px-4 py-3 text-small">
              <summary className="inline-flex items-center gap-1 rounded-xs font-semibold text-link pointer-coarse:min-h-11">
                <Icon name="chev-d" size={16} />
                Where do I find these?
              </summary>
              {r2 ? <R2Steps /> : <AmazonSteps />}
            </details>
          </>
        )}
      </div>
      {status &&
        (status.kind === "ok" ? (
          <Banner tone="ok" className="mt-5">
            <b className="font-semibold">Connected.</b> {status.text}
          </Banner>
        ) : (
          <Banner
            tone="bad"
            title="Couldn't connect"
            className="mt-5"
            action={
              <Button type="button" size="sm" icon="refresh" loading={busy === "test"} disabled={!!busy || !filled} onClick={test}>
                Test again
              </Button>
            }
          >
            {status.text}
          </Banner>
        ))}
      <ActionBar pinned={page}>
        <Button type="button" size={page ? "lg" : "default"} onClick={test} loading={busy === "test"} disabled={!!busy || !filled}>
          {busy === "test" ? "Testing" : "Test connection"}
        </Button>
        <Button type="submit" variant="primary" size={page ? "lg" : "default"} loading={busy === "connect"} disabled={!!busy}>
          {page ? "Continue" : busy === "connect" ? "Connecting" : "Connect and continue"}
        </Button>
      </ActionBar>
    </form>
  );
}

function AmazonSteps() {
  return (
    <>
      <ol className="mt-2 flex list-decimal flex-col gap-2 pl-5 text-ink marker:text-muted">
        <li>
          The storage name is in{" "}
          <a className="font-medium text-link underline" href="https://console.aws.amazon.com/s3/buckets" target="_blank" rel="noreferrer">
            Amazon S3, under Buckets
          </a>
          . Copy the name exactly.
        </li>
        <li>
          Open{" "}
          <a className="font-medium text-link underline" href="https://console.aws.amazon.com/iam/home#/users" target="_blank" rel="noreferrer">
            Amazon IAM, under Users
          </a>
          , choose the user you made for Drey, then Security credentials, then Create access key.
        </li>
        <li>Copy the Access key ID and the Secret access key into the two boxes above. Amazon shows the secret only once.</li>
      </ol>
      <p className="mt-2 text-muted">
        No user for Drey yet? The permissions it needs are listed in{" "}
        <a className="font-medium text-link underline" href={BEFORE_YOU_START} target="_blank" rel="noreferrer">
          the permissions guide
        </a>
        .
      </p>
    </>
  );
}

function R2Steps() {
  return (
    <ol className="mt-2 flex list-decimal flex-col gap-2 pl-5 text-ink marker:text-muted">
      <li>
        In{" "}
        <a className="font-medium text-link underline" href="https://dash.cloudflare.com/" target="_blank" rel="noreferrer">
          the Cloudflare dashboard
        </a>
        , open R2, then your bucket, then Settings. Copy the address under S3 API into Bucket address.
      </li>
      <li>Back on the R2 page, choose Manage API tokens, then Create API token. Give it Object Read &amp; Write, for this bucket only.</li>
      <li>Copy the Access Key ID and the Secret Access Key into the two boxes above. Cloudflare shows the secret only once.</li>
    </ol>
  );
}

const NUMBER_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const countWord = (n: number) => NUMBER_WORDS[n] ?? n.toLocaleString("en-GB");

function describe(c: Check): { title: string; note?: string } {
  const pass = c.status === "pass";
  switch (c.id) {
    case "permissions":
      return pass
        ? { title: "Drey can read and write files" }
        : { title: "Drey can't read and write files yet", note: "Let Drey's sign-in list, read, write and delete files, then check again." };
    case "multipart":
      return pass ? { title: "Large files can upload in pieces" } : { title: "Large uploads are refused", note: "Let Drey's sign-in upload large files in pieces, then check again." };
    case "encryption":
      return pass
        ? { title: "Files are encrypted at rest" }
        : { title: "Files aren't encrypted at rest", note: "Optional. Turn on default encryption for this storage in Amazon to add it." };
    case "cors-read":
      return { title: "Drey couldn't read the browser upload rules", note: "Drey will try to add its own rule anyway." };
    case "cors":
      return pass
        ? { title: "Browsers can upload straight to your storage" }
        : { title: "Browsers can't upload straight to your storage yet", note: "Without this, uploads and previews won't work." };
    case "versioning":
      return pass ? { title: "Deleted files are kept" } : { title: "Deleted files aren't kept yet", note: "Turn on “Keep deleted files” so Recently deleted and Undo always work." };
    case "no-versions":
      return { title: "Deleted files can't be kept", note: "Cloudflare R2 has no Recently deleted, so a deleted file is gone for good. Drey asks before big deletions." };
    default:
      return { title: c.label };
  }
}

const STATUS_ICON: Record<Check["status"], { icon: IconName; className: string; sr: string }> = {
  pass: { icon: "ok", className: "text-ok", sr: "Passed" },
  fail: { icon: "error", className: "text-bad", sr: "Needs a fix" },
  warn: { icon: "warning", className: "text-warn", sr: "Worth a look" },
};

export function BucketChecks({
  bucketId,
  bucketName,
  onReady,
  onBack,
  layout = "panel",
  footnote,
}: {
  bucketId: number;
  bucketName: string;
  onReady?: () => void;
  onBack?: () => void;
  layout?: Layout;
  footnote?: React.ReactNode;
}) {
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [rule, setRule] = useState<unknown>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const shown = useRef(false);

  async function run(path = "checks") {
    setBusy(path);
    setError("");
    try {
      const r = await api<{ checks: Check[]; ready: boolean; corsRule: unknown }>(`/buckets/${bucketId}/${path}`, { body: {} });
      setChecks(r.checks);
      setReady(r.ready);
      setRule(r.corsRule);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => {
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bucketId]);

  useEffect(() => {
    if (!checks || shown.current || !listRef.current) return;
    shown.current = true;
    const t = riseIn(listRef.current.children, { stagger: 0.04 });
    // Finish before stopping: a half-played entrance would leave the rows hidden.
    return () => void t?.progress(1).kill();
  }, [checks]);

  const total = checks?.length ?? 0;
  const failing = checks?.filter((c) => c.status === "fail").length ?? 0;
  const passed = checks?.filter((c) => c.status === "pass").length ?? 0;
  const fixable = checks?.filter((c) => c.status === "fail" && c.fix).length ?? 0;
  const firstFix = checks?.find((c) => c.status === "fail" && c.fix)?.id;
  const page = layout === "page";

  const title = !checks ? "Checking your storage" : page ? `${countWord(total)} quick checks` : failing ? `${failing === 1 ? "One thing" : `${countWord(failing)} things`} to fix before you start` : "Your storage is ready";
  const summary = !checks
    ? "This takes a few seconds."
    : failing
      ? `${passed} of ${total} passed. ${failing === 1 ? "One needs" : `${countWord(failing)} need`} a fix before you start${fixable ? `, and Drey can ${fixable === failing ? (fixable === 1 ? "do it" : "do them") : `do ${fixable === 1 ? "one" : countWord(fixable).toLowerCase()}`} for you` : ""}.`
      : passed === total
        ? `All ${total} passed. Your storage is ready.`
        : `${passed} of ${total} passed. The rest are optional, so you can carry on.`;

  return (
    <div>
      {page ? (
        <StepHeading title={title} description={summary} />
      ) : (
        <div>
          <h2 className="text-h3 text-ink">{title}</h2>
          <p className="mt-0.5 text-small text-muted">{summary}</p>
        </div>
      )}
      <p className="mt-2 font-mono text-caption text-muted ellipsis" title={bucketName}>
        {bucketName}
      </p>
      {error && (
        <Banner
          tone="bad"
          className="mt-4"
          action={
            <Button type="button" size="sm" icon="refresh" loading={busy === "checks"} disabled={!!busy} onClick={() => run()}>
              Check again
            </Button>
          }
        >
          {error}
        </Banner>
      )}
      {!checks && !error && <ListSkeleton rows={5} row="py-3.5" label="Checking your storage" className="mt-4" />}
      {checks && (
        <ul ref={listRef} className="mt-4">
          {checks.map((c) => {
            const d = describe(c);
            const s = STATUS_ICON[c.status];
            return (
              <li key={c.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 border-t border-line py-3.5">
                <Icon name={s.icon} size={24} className={s.className} />
                <div className="min-w-0 flex-1 basis-48">
                  <p className="text-[15px] leading-[22px] font-semibold text-ink">
                    <span className="sr-only">{s.sr}: </span>
                    {d.title}
                  </p>
                  {d.note && <p className="text-small text-muted">{d.note}</p>}
                  {c.status !== "pass" && (
                    <details className="mt-1 text-small" open={c.fix === "cors" && error ? true : undefined}>
                      <summary className="inline-flex items-center gap-1 rounded-xs font-medium text-link pointer-coarse:min-h-11">
                        <Icon name="chev-d" size={16} />
                        {c.fix === "cors" ? "Details, or set it up by hand" : "Details"}
                      </summary>
                      <p className="mt-1 text-muted">{c.detail}</p>
                      {c.fix === "cors" && (
                        <pre className="mt-2 max-h-64 overflow-auto rounded-md border border-line bg-sunken p-3 font-mono text-caption text-ink">{JSON.stringify([rule], null, 2)}</pre>
                      )}
                    </details>
                  )}
                </div>
                {c.fix && (
                  <Button
                    type="button"
                    size="sm"
                    variant={!ready && c.id === firstFix ? "primary" : "default"}
                    icon="wand"
                    loading={busy === (c.fix === "cors" ? "cors" : "versioning")}
                    disabled={!!busy}
                    onClick={() => run(c.fix === "cors" ? "cors" : "versioning")}
                  >
                    {c.fix === "versioning" ? (
                      <>
                        Turn on<span className="sr-only"> Keep deleted files</span>
                      </>
                    ) : (
                      "Fix it for me"
                    )}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {page && checks && (
        <Button type="button" size="sm" icon="refresh" className="mt-3" loading={busy === "checks"} disabled={!!busy} onClick={() => run()}>
          Check again
        </Button>
      )}
      {footnote && <p className="mt-3 text-small text-muted">{footnote}</p>}
      <ActionBar pinned={page} align={page ? "end" : "start"} onBack={onBack}>
        {!page && (
          <Button type="button" icon="refresh" loading={busy === "checks"} disabled={!!busy} onClick={() => run()}>
            Check again
          </Button>
        )}
        {onReady && (
          <Button type="button" size={page ? "lg" : "default"} variant={ready ? "primary" : "default"} disabled={!ready || !!busy} onClick={onReady}>
            Continue
          </Button>
        )}
      </ActionBar>
    </div>
  );
}

type ScanInfo = {
  bucket: { scan: { state: string; listed: number; total: number | null; current: string | null; error: string | null } };
  running: boolean;
  counts: Record<string, number>;
};

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const WAITING_KINDS = ["w-20", "w-16", "w-14", "w-24"];

export function IndexProgress({
  bucketId,
  start,
  layout = "panel",
  actions,
  onStarted,
  onDone,
  onBack,
}: {
  bucketId: number;
  start: boolean;
  layout?: Layout;
  actions?: React.ReactNode;
  onStarted?: () => void;
  onDone?: () => void;
  onBack?: () => void;
}) {
  const [info, setInfo] = useState<ScanInfo | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const startedFor = useRef<number | null>(null);
  const onStartedRef = useRef(onStarted);
  const onDoneRef = useRef(onDone);
  const rowsRef = useRef<HTMLUListElement>(null);
  const shown = useRef(false);

  useEffect(() => {
    onStartedRef.current = onStarted;
    onDoneRef.current = onDone;
  });

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const fail = (err: unknown) => {
      if (!stop) setError(errorText(err));
    };
    const poll = async () => {
      try {
        const r = await api<ScanInfo>(`/buckets/${bucketId}/scan`);
        if (stop) return;
        setInfo(r);
        if (r.running || r.bucket.scan.state === "running") timer = setTimeout(poll, 1500);
        else onDoneRef.current?.();
      } catch (err) {
        fail(err);
      }
    };
    // A retry only resumes polling; the read itself is started once per storage.
    const begin =
      start && startedFor.current !== bucketId
        ? api(`/buckets/${bucketId}/scan`, { body: {} }).then(() => {
            startedFor.current = bucketId;
            onStartedRef.current?.();
          })
        : Promise.resolve();
    begin.then(poll, fail);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [bucketId, start, attempt]);

  function retry() {
    setError("");
    setAttempt((a) => a + 1);
  }

  useEffect(() => {
    if (!info || shown.current || !rowsRef.current) return;
    shown.current = true;
    const t = riseIn(rowsRef.current.children, { stagger: 0.04 });
    return () => void t?.progress(1).kill();
  }, [info]);

  const page = layout === "page";
  const s = info?.bucket.scan;
  const running = s?.state === "running";
  const title = !s ? "Getting ready to read your files" : running ? "Your files are being read" : s.state === "error" ? "The index stopped" : s.listed ? `You already have ${plural(s.listed, "file", "files")}` : "Your storage is empty";
  const description = !s || running
    ? "You can carry on now. Folders fill in as they're read, and nothing in your storage changes while Drey reads it."
    : s.state === "error"
      ? "What was read so far is kept. You can read it again from Storage in Settings."
      : s.listed
        ? "They stay exactly where they are, with the same names and folders. Nothing is copied or moved."
        : "Add files once you're in. They go straight to your storage.";

  const errorBanner = error && (
    <Banner
      tone="bad"
      title={info ? "Progress stopped updating" : "Couldn't start reading your storage"}
      className={info ? "mt-4" : page ? "mt-5" : undefined}
      action={
        <Button type="button" size="sm" icon="refresh" onClick={retry}>
          Try again
        </Button>
      }
    >
      {error}
    </Banner>
  );

  let body: React.ReactNode;
  if (error && (!info || !s)) {
    body = errorBanner;
  } else if (!info || !s) {
    body = (
      <LoadingRegion label="Getting ready to read your files" className={page ? "mt-5" : undefined}>
        <Skeleton className="my-1 h-3.5 w-48" />
        <Skeleton className="mt-2 h-2 w-full rounded-full" />
        <div className="mt-4">
          {WAITING_KINDS.map((width) => (
            <div key={width} className="flex items-center gap-3 border-t border-line py-2.5">
              <Skeleton className="size-9 shrink-0 rounded-[9px]" />
              <Skeleton className={cn("h-3.5", width)} />
              <Skeleton className="ml-auto h-3 w-14" />
            </div>
          ))}
        </div>
      </LoadingRegion>
    );
  } else {
    const pct = s.total ? Math.min(100, Math.round((s.listed / s.total) * 100)) : null;
    const c = info.counts;
    const other = Object.entries(c)
      .filter(([k]) => !["folders", "image", "video"].includes(k))
      .reduce((a, [, n]) => a + n, 0);
    const rows: { kind: FileKind; label: string; count: string }[] = [
      { kind: "folder", label: "Folders", count: plural(c.folders ?? 0, "folder", "folders") },
      { kind: "image", label: "Photos", count: plural(c.image ?? 0, "file", "files") },
      { kind: "video", label: "Videos", count: plural(c.video ?? 0, "file", "files") },
      { kind: "file", label: "Other files", count: plural(other, "file", "files") },
    ];
    body = (
      <>
        <div className={page ? "mt-5" : undefined} aria-live="polite">
          <p className="flex flex-wrap items-baseline gap-x-2 text-body">
            <strong className="font-semibold text-ink">
              {running
                ? `${s.listed.toLocaleString("en-GB")}${s.total ? ` of ${s.total.toLocaleString("en-GB")}` : ""} files listed`
                : s.state === "error"
                  ? page
                    ? `${s.listed.toLocaleString("en-GB")} files read before it stopped`
                    : "The index stopped"
                  : `${s.listed.toLocaleString("en-GB")} files indexed`}
            </strong>
            {pct !== null && running && <span className="text-muted">{pct}%</span>}
          </p>
          {running && <Progress value={pct} label="Indexing progress" className="mt-2" />}
          {s.current && (
            <p className="mt-2 font-mono text-caption text-muted ellipsis" title={s.current}>
              {s.current}
            </p>
          )}
        </div>
        {errorBanner}
        {s.error && (
          <Banner tone="bad" className="mt-4">
            {s.error}
          </Banner>
        )}
        <ul ref={rowsRef} className="mt-4">
          {rows.map((r) => (
            <li key={r.label} className="flex items-center gap-3 border-t border-line py-2.5">
              <FileIcon kind={r.kind} />
              <span className="min-w-0 flex-1 font-semibold text-ink">{r.label}</span>
              <span className="text-small text-muted">{r.count}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-small text-muted">Thumbnails and video posters are made in the background after listing. It's safe to close this tab.</p>
      </>
    );
  }

  return (
    <div>
      {page && <StepHeading title={title} description={description} />}
      {body}
      {(actions || onBack) && (
        <ActionBar pinned={page} align={page ? "end" : "start"} onBack={onBack}>
          {actions}
        </ActionBar>
      )}
    </div>
  );
}
