"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, errorText } from "@/client/api";
import { BucketChecks, BucketConnectForm, IndexProgress, type ConnectDraft, type ConnectedStorage } from "@/components/BucketSetup";
import { ActionBar, PasswordInput, SetupTopBar, StepHeading } from "@/components/setup/WizardChrome";
import { Banner, Button, Field, Input, Logo, Mascot } from "@/components/ui";
import { WelcomeStage } from "@/components/welcome/WelcomeStage";
import { flag } from "@/lib/flags";
import { BEFORE_YOU_START } from "@/lib/iam-policy";
import { deviceTimeZone, zoneLabel } from "@/client/time-zones";
import { TimeZonePicker } from "@/components/TimeZonePicker";

const STEPS = ["You", "Storage", "Checks", "Your files"];

const BEFORE: [string, string][] = [
  ["A storage for your files", "bucket"],
  ["A user for Drey", "IAM user"],
  ["Permissions for that user", "policy"],
  ["A sign-in for that user", "access key"],
];

function Welcome({ onStart }: { onStart: () => void }) {
  return (
    <main className="paper-dots min-h-dvh px-4 pt-16 pb-[calc(40px+var(--safe-bottom))] md:px-8 md:pt-28">
      <div className="mx-auto flex max-w-[560px] flex-col items-center text-center">
        <Logo size={96} draw title="Drey" />
        <h1 className="mt-6 font-hand text-[40px] leading-[1.05] font-bold text-ink md:text-[56px]">
          Yours to <span className="marker">keep</span>,
          <br />
          yours to share.
        </h1>
        <p className="mt-4 max-w-[420px] text-body-lg text-muted">
          Let&rsquo;s set up your own drive. It takes about five minutes once you have Amazon storage.{" "}
          <Link href={BEFORE_YOU_START} className="font-medium text-link underline">
            See what to have ready
          </Link>
        </p>
        <Button variant="primary" size="lg" className="mt-7 min-w-[220px]" onClick={onStart}>
          Set up Drey
        </Button>
        <Mascot pose="hello" size={120} drawKey="setup-welcome" className="mt-6" />
      </div>
    </main>
  );
}

export function SetupWizard({ hasOwner, bucket: initialBucket }: { hasOwner: boolean; bucket: ConnectedStorage | null }) {
  const router = useRouter();
  const [welcome, setWelcome] = useState(!hasOwner);
  const [step, setStep] = useState(hasOwner ? (initialBucket ? 2 : 1) : 0);
  const [bucket, setBucket] = useState(initialBucket);
  const [draft, setDraft] = useState<ConnectDraft | undefined>();
  const [scannedFor, setScannedFor] = useState<number | null>(null);
  const [form, setForm] = useState({ name: "", email: "", password: "", dreyName: "", timeZone: "" });
  const [pickingZone, setPickingZone] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState("");
  const mainRef = useRef<HTMLElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    setForm((f) => (f.timeZone ? f : { ...f, timeZone: deviceTimeZone() }));
  }, []);

  useEffect(() => {
    if (!moved.current) {
      moved.current = true;
      return;
    }
    window.scrollTo({ top: 0 });
    mainRef.current?.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
  }, [step, welcome]);

  async function createOwner(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/setup/owner", { body: form });
      setStep(1);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    setFinishing(true);
    setFinishError("");
    try {
      await api("/setup/done", { body: {} });
    } catch (err) {
      setFinishing(false);
      setFinishError(errorText(err));
      return;
    }
    router.push("/home");
    router.refresh();
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  if (welcome) return flag("organise") ? <WelcomeStage onStart={() => setWelcome(false)} /> : <Welcome onStart={() => setWelcome(false)} />;

  return (
    <div className="min-h-dvh bg-paper">
      <SetupTopBar steps={STEPS} current={step} />
      <main ref={mainRef} className="mx-auto max-w-[560px] px-4 pt-6 pb-[calc(176px+var(--safe-bottom))] md:px-8 md:pt-14 md:pb-14">
        {step === 0 && (
          <form key="owner" onSubmit={createOwner} className="motion-safe:animate-rise-in">
            <StepHeading
              title="Hi, I’m the owner"
              description="You’ll see everything and invite everyone else. There’s one owner per Drey, and only the first person to open this address can finish setup."
            />
            <div className="mt-6 flex flex-col gap-4">
              <Field label="Your name">
                <Input required value={form.name} onChange={set("name")} autoComplete="name" />
              </Field>
              <Field label="Email" hint="You sign in with this. We never share it.">
                <Input required type="email" value={form.email} onChange={set("email")} autoComplete="email" autoCapitalize="off" spellCheck={false} />
              </Field>
              <Field label="Password" hint="At least 12 characters. You can add a passkey after setup.">
                <PasswordInput required minLength={12} value={form.password} onChange={set("password")} autoComplete="new-password" />
              </Field>
              <Field label="Name this Drey" optional hint="Guests see this name in invites and on shared links.">
                <Input value={form.dreyName} onChange={set("dreyName")} placeholder="e.g. Biswas family" />
              </Field>
              {pickingZone ? (
                <Field label="Your time zone" hint="Dates and times across Drey follow this clock. You can change it later in Settings.">
                  <TimeZonePicker value={form.timeZone} onChange={(timeZone) => setForm((f) => ({ ...f, timeZone }))} />
                </Field>
              ) : (
                form.timeZone && (
                  <p className="flex min-h-11 flex-wrap items-center gap-x-2 text-small text-muted">
                    <span>
                      Your time zone: <span className="font-semibold text-ink">{zoneLabel(form.timeZone)}</span>
                    </span>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setPickingZone(true)}>
                      Change
                    </Button>
                  </p>
                )
              )}
            </div>
            {error && (
              <Banner tone="bad" title="Couldn't create the owner" className="mt-5">
                {error}
              </Banner>
            )}
            <ActionBar pinned onBack={() => setWelcome(true)}>
              <Button type="submit" variant="primary" size="lg" loading={busy}>
                {busy ? "Creating" : "Continue"}
              </Button>
            </ActionBar>
          </form>
        )}

        {step === 1 && (
          <section key="connect" className="motion-safe:animate-rise-in">
            <StepHeading
              title="Connect your storage"
              description="Use Amazon S3 storage that’s empty or already full of files. Drey reads what’s there and never moves anything. Drey works with Amazon S3 only for now."
            />
            <section aria-labelledby="before-start" className="mt-5 rounded-md border border-line bg-surface px-4 py-3">
              <h2 id="before-start" className="text-small font-semibold text-ink">
                Before you start
              </h2>
              <p className="mt-0.5 text-small text-muted">Have these four things from Amazon ready:</p>
              <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-small text-ink marker:text-muted">
                {BEFORE.map(([plain, amazon]) => (
                  <li key={plain}>
                    {plain} <span className="text-muted">· Amazon calls it “{amazon}”</span>
                  </li>
                ))}
              </ul>
              <Link href={BEFORE_YOU_START} target="_blank" className="mt-2 inline-flex min-h-11 items-center gap-1 text-small font-medium text-link underline">
                Step-by-step guide, with the permissions to copy
              </Link>
            </section>
            <div className="mt-6">
              <BucketConnectForm
                layout="page"
                existing={bucket}
                initial={draft}
                onDisconnected={() => setBucket(null)}
                onConnected={(b, d) => {
                  setBucket(b);
                  setDraft(d);
                  setScannedFor(null);
                  setStep(2);
                }}
              />
            </div>
          </section>
        )}

        {step === 2 && bucket && (
          <section key="checks" className="motion-safe:animate-rise-in">
            <BucketChecks
              layout="page"
              bucketId={bucket.id}
              bucketName={bucket.name}
              onReady={() => setStep(3)}
              onBack={() => setStep(1)}
              footnote="Files go straight between your browser and your storage, so it has to accept requests from this address."
            />
          </section>
        )}

        {step === 3 && bucket && (
          <section key="index" className="motion-safe:animate-rise-in">
            <IndexProgress
              layout="page"
              bucketId={bucket.id}
              start={scannedFor !== bucket.id}
              onStarted={() => setScannedFor(bucket.id)}
              onBack={() => setStep(2)}
              actions={
                <Button type="button" variant="primary" size="lg" iconEnd="chev-r" loading={finishing} onClick={finish}>
                  Go to Home
                </Button>
              }
            />
            {finishError && (
              <Banner
                tone="bad"
                title="Couldn't finish setup"
                className="mt-5"
                action={
                  <Button type="button" size="sm" icon="refresh" disabled={finishing} onClick={finish}>
                    Try again
                  </Button>
                }
              >
                {finishError}
              </Banner>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
