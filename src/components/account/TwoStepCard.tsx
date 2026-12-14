"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatDay, formatWhen } from "@/client/format";
import { qrSvg } from "@/client/qr";
import { Badge, Banner, Button, Card, CardHeader, Field, Icon, InlinePanel, Input, Skeleton, toast } from "@/components/ui";
import { CodeInput } from "@/components/auth/CodeInput";
import { PrintCodes } from "./PrintCodes";
import { QrCode } from "./QrCode";
import { jumpTo } from "@/client/hash";

export type TwoStepStatus = {
  enabled: boolean;
  enabledAt: number | null;
  pending: boolean;
  required: boolean;
  deadline: number | null;
  blocked: boolean;
  exempt?: boolean;
  passkeySession?: boolean;
  recovery: { total: number; left: number; used: { at: number; device: string | null }[] };
};

type Setup = { secret: string; uri: string };
type Confirming = "codes" | "off";

const groups = (text: string) => text.match(/.{1,4}/g)?.join(" ") ?? text;

function codesText(codes: string[], email: string, dreyName: string) {
  return [
    `${dreyName} recovery codes for ${email}`,
    `Made ${formatWhen(Date.now(), { relative: false })}`,
    "",
    "Each code works once, in place of the code from your authenticator app.",
    "Making new codes cancels these. Keep them somewhere safe and private.",
    "",
    ...codes,
    "",
  ].join("\n");
}

async function copy(text: string, ok: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.ok(ok);
  } catch {
    toast.error("Couldn’t copy", { description: "Select the text and copy it yourself." });
  }
}

function download(text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "drey-recovery-codes.txt";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function StepNumber({ n }: { n: number }) {
  return (
    <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-selected text-caption font-semibold text-link">
      {n}
    </span>
  );
}

function CodeProof({
  useRecovery,
  setUseRecovery,
  code,
  setCode,
  recovery,
  setRecovery,
  invalid,
  disabled,
  shake,
  onComplete,
}: {
  useRecovery: boolean;
  setUseRecovery: (v: boolean) => void;
  code: string;
  setCode: (v: string) => void;
  recovery: string;
  setRecovery: (v: string) => void;
  invalid: boolean;
  disabled: boolean;
  shake: number;
  onComplete: (v: string) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      {useRecovery ? (
        <Field label="Recovery code" hint="One of the codes you saved. Using it here uses it up.">
          <Input
            autoFocus
            value={recovery}
            onChange={(e) => setRecovery(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            maxLength={20}
            invalid={invalid}
            inputClassName="font-mono tracking-[0.08em] uppercase"
          />
        </Field>
      ) : (
        <div>
          <p className="mb-2 text-small font-semibold text-ink">Code from your authenticator app</p>
          <div className="[&>div]:mx-0">
            <CodeInput value={code} onChange={setCode} onComplete={onComplete} invalid={invalid} disabled={disabled} shake={shake} autoFocus />
          </div>
        </div>
      )}
      <p className="text-small text-muted">
        <button
          type="button"
          onClick={() => setUseRecovery(!useRecovery)}
          className="hit-area relative rounded-xs text-link underline underline-offset-[3px] hover:text-ink"
        >
          {useRecovery ? "Use the code from my app instead" : "No phone with you? Use a recovery code"}
        </button>
      </p>
    </div>
  );
}

export function TwoStepCard({ email, dreyName }: { email: string; dreyName: string }) {
  const [status, setStatus] = useState<TwoStepStatus | null>(null);
  const [loadError, setLoadError] = useState("");
  const [setup, setSetup] = useState<Setup | null>(null);
  const [fresh, setFresh] = useState<string[] | null>(null);
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [shake, setShake] = useState(0);
  const [printing, setPrinting] = useState(0);
  const donePrinting = useCallback(() => setPrinting(0), []);
  const scannable = useMemo(() => !!setup && qrSvg(setup.uri) !== null, [setup]);

  const load = () => {
    setLoadError("");
    api<TwoStepStatus>("/me/two-step").then(setStatus, (e) => setLoadError(errorText(e)));
  };
  useEffect(load, []);

  const loaded = !!status;
  useEffect(() => {
    if (loaded && location.hash === "#two-step") jumpTo(document.getElementById("two-step"));
  }, [loaded]);

  const resetProof = () => {
    setCode("");
    setRecovery("");
    setUseRecovery(false);
    setError("");
  };

  const fail = (e: unknown) => {
    setError(errorText(e));
    setShake((n) => n + 1);
    setCode("");
  };

  async function begin() {
    setBusy("setup");
    setError("");
    try {
      setSetup(await api<Setup>("/me/two-step/setup", { body: {} }));
      resetProof();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  }

  async function cancelSetup() {
    setSetup(null);
    resetProof();
    try {
      setStatus(await api<TwoStepStatus>("/me/two-step/setup", { method: "DELETE", body: {} }));
    } catch {
      load();
    }
  }

  async function turnOn(digits = code) {
    if (busy) return;
    if (digits.length !== 6) return fail(new Error("Enter all 6 digits from your authenticator app."));
    setBusy("confirm");
    setError("");
    try {
      const r = await api<{ codes: string[]; status: TwoStepStatus }>("/me/two-step/confirm", { body: { code: digits } });
      setSetup(null);
      setFresh(r.codes);
      setStatus(r.status);
      resetProof();
      toast.ok("Two-step sign-in is on.");
    } catch (e) {
      fail(e);
    } finally {
      setBusy("");
    }
  }

  async function prove(which: Confirming, digits = code) {
    if (busy) return;
    if (!useRecovery && digits.length !== 6) return fail(new Error("Enter all 6 digits from your authenticator app."));
    if (useRecovery && !recovery.trim()) return fail(new Error("Enter one of your recovery codes."));
    setBusy(which);
    setError("");
    const body = useRecovery ? { recoveryCode: recovery } : { code: digits };
    try {
      if (which === "codes") {
        const r = await api<{ codes: string[]; status: TwoStepStatus }>("/me/two-step/recovery-codes", { body });
        setFresh(r.codes);
        setStatus(r.status);
        toast.ok("New recovery codes made. The old ones no longer work.");
      } else {
        setStatus(await api<TwoStepStatus>("/me/two-step/off", { body }));
        toast.ok("Two-step sign-in is off.");
      }
      setConfirming(null);
      resetProof();
    } catch (e) {
      fail(e);
    } finally {
      setBusy("");
    }
  }

  const openConfirm = (which: Confirming) => {
    resetProof();
    setFresh(null);
    setConfirming(which);
  };

  const title = <span id="two-step-title">Two-step sign-in</span>;

  if (!status)
    return (
      <Card as="section" id="two-step" aria-labelledby="two-step-title" className="scroll-mt-6">
        <CardHeader title={title} />
        {loadError ? (
          <Banner
            tone="bad"
            action={
              <Button size="sm" type="button" onClick={load}>
                Try again
              </Button>
            }
          >
            {loadError}
          </Banner>
        ) : (
          <div aria-busy="true">
            <span className="sr-only" role="status">
              Loading two-step sign-in
            </span>
            <Skeleton className="h-12 w-full rounded-md" />
          </div>
        )}
      </Card>
    );

  const { recovery: rc } = status;
  const due = status.deadline !== null ? formatWhen(status.deadline, { style: "sentence" }) : "";

  return (
    <Card as="section" id="two-step" aria-labelledby="two-step-title" className="scroll-mt-6">
      <CardHeader title={title} description="After your password, Drey asks for a code from an app on your phone." />

      {status.required && !status.enabled && status.passkeySession && (
        <Banner tone="info" icon="passkey" className="mb-4" title="Your passkey counts as two-step sign-in">
          {status.deadline !== null && status.deadline > Date.now()
            ? `You signed in with a passkey, so you’re covered. Set up codes too by ${due}, or password sign-ins will be paused after that.`
            : "You signed in with a passkey, so you’re covered. Set up codes too, so signing in with your password works again."}
        </Banner>
      )}

      {status.exempt && !status.enabled && (
        <Banner tone="neutral" className="mb-4">
          The owner exempted you from the two-step policy, so it’s up to you. It still keeps your account safer.
        </Banner>
      )}

      {status.required && !status.enabled && !status.passkeySession && (
        <Banner tone={status.blocked ? "bad" : "warn"} className="mb-4" title={status.blocked ? "Two-step sign-in is required now" : "Two-step sign-in is required"}>
          {status.blocked
            ? "Set it up below to keep using your files and shares."
            : `The owner asks everyone with your access to use it. Set it up by ${due}, or Drey will pause your access until you do.`}
        </Banner>
      )}

      <div className="flex items-center gap-3 border-t border-line py-3">
        <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-[9px] bg-sunken text-muted">
          <Icon name="shield-check" size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
            Authenticator app
            {status.enabled ? <Badge tone="ok" icon="check">On</Badge> : <Badge tone="neutral">Off</Badge>}
          </p>
          <p className="text-small text-muted">
            {status.enabled && status.enabledAt ? `Turned on ${formatDay(status.enabledAt)}.` : "Works with 1Password, Google Authenticator, Microsoft Authenticator and others."}
          </p>
        </div>
        {!status.enabled && !setup && (
          <Button size="sm" type="button" icon="shield-check" onClick={begin} loading={busy === "setup"} disabled={!!busy}>
            Set up
          </Button>
        )}
      </div>

      {error && !setup && !confirming && (
        <Banner
          tone="bad"
          className="mb-3"
          action={
            <Button size="sm" type="button" onClick={begin}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}

      {setup && (
        <InlinePanel title="Set up two-step sign-in" icon="shield-check" onClose={cancelSetup} className="mb-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void turnOn();
            }}
          >
            <ol className="flex flex-col gap-5">
              <li className="flex gap-3">
                <StepNumber n={1} />
                <p className="min-w-0 flex-1 text-body text-ink">Open an authenticator app on your phone and choose to add an account.</p>
              </li>
              <li className="flex gap-3">
                <StepNumber n={2} />
                <div className="min-w-0 flex-1">
                  {scannable ? (
                    <p className="text-body text-ink">
                      <span className="pointer-coarse:hidden">Scan this QR code with the app, or type in the setup secret. </span>
                      <span className="pointer-fine:hidden">Open it in your app with the button below, scan the QR code from another device, or type in the setup secret. </span>
                      Choose a time-based code if the app asks.
                    </p>
                  ) : (
                    <p className="text-body text-ink">Type in this setup secret. Choose a time-based code if the app asks.</p>
                  )}
                  <div className="mt-3 flex flex-wrap items-start gap-x-5 gap-y-3">
                    <QrCode text={setup.uri} label={`QR code to add ${dreyName} to your authenticator app`} />
                    <div className="min-w-0 flex-1 basis-56">
                      <p className="text-small font-semibold text-ink">Setup secret</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <code className="min-w-0 rounded-sm bg-sunken px-3 py-2 font-mono text-body font-semibold tracking-[0.04em] break-all text-ink select-all">
                          {groups(setup.secret)}
                        </code>
                        <Button size="sm" type="button" icon="copy" onClick={() => void copy(setup.secret, "Setup secret copied")}>
                          Copy secret
                        </Button>
                      </div>
                      <p className="mt-2 text-small text-muted">
                        Account: {email} · Issuer: {dreyName}
                      </p>
                      <Button size="sm" variant="ghost" href={setup.uri} icon="external" className="mt-2 pointer-fine:hidden">
                        Open in my authenticator app
                      </Button>
                    </div>
                  </div>
                </div>
              </li>
              <li className="flex gap-3">
                <StepNumber n={3} />
                <div className="min-w-0 flex-1">
                  <p className="mb-2 text-body text-ink">Enter the 6-digit code the app shows.</p>
                  <div className="[&>div]:mx-0">
                    <CodeInput
                      value={code}
                      onChange={(v) => {
                        setCode(v);
                        if (error) setError("");
                      }}
                      onComplete={(v) => void turnOn(v)}
                      invalid={!!error}
                      disabled={busy === "confirm"}
                      shake={shake}
                      label="6-digit code from your authenticator app"
                    />
                  </div>
                </div>
              </li>
            </ol>
            {error && (
              <Banner tone="bad" className="mt-4">
                {error}
              </Banner>
            )}
            <div className="mt-5 flex flex-wrap justify-end gap-2 max-sm:flex-col max-sm:items-stretch">
              <Button type="button" variant="ghost" onClick={cancelSetup}>
                Cancel
              </Button>
              <Button type="submit" loading={busy === "confirm"}>
                {busy === "confirm" ? "Checking" : "Turn on"}
              </Button>
            </div>
          </form>
        </InlinePanel>
      )}

      {fresh && (
        <InlinePanel
          tone="ok"
          title="Save your recovery codes"
          description="If you lose your phone, each code signs you in once. Drey shows them only now."
          className="mb-3"
          footer={
            <>
              <Button type="button" icon="copy" onClick={() => void copy(codesText(fresh, email, dreyName), "Recovery codes copied")}>
                Copy all
              </Button>
              <Button type="button" icon="download" onClick={() => download(codesText(fresh, email, dreyName))}>
                Download .txt
              </Button>
              <Button type="button" icon="doc" onClick={() => setPrinting((n) => n + 1)}>
                Print
              </Button>
              <Button type="button" variant="ghost" onClick={() => setFresh(null)}>
                I saved them
              </Button>
            </>
          }
        >
          <ul aria-label="Recovery codes" className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-md bg-sunken p-4 sm:grid-cols-3">
            {fresh.map((c) => (
              <li key={c} className="font-mono text-[15px] font-semibold tracking-[0.04em] text-ink">
                {c}
              </li>
            ))}
          </ul>
          {printing > 0 && <PrintCodes key={printing} codes={fresh} email={email} dreyName={dreyName} onDone={donePrinting} />}
        </InlinePanel>
      )}

      {status.enabled && (
        <div className="border-t border-line pt-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="min-w-0 flex-1 basis-48">
              <p className="font-semibold text-ink">
                Recovery codes · {rc.left} of {rc.total} left
              </p>
              <p className="text-small text-muted">Each works once. Making new codes cancels the old ones.</p>
            </div>
            {confirming !== "codes" && (
              <Button size="sm" type="button" icon="refresh" onClick={() => openConfirm("codes")} disabled={!!busy}>
                Make new codes
              </Button>
            )}
          </div>
          {rc.left <= 3 && (
            <Banner tone={rc.left === 0 ? "bad" : "warn"} className="mt-3">
              {rc.left === 0 ? "You have no recovery codes left. Make new ones so a lost phone can’t lock you out." : `Only ${rc.left} left. Make new codes so a lost phone can’t lock you out.`}
            </Banner>
          )}
          {rc.used.length > 0 && (
            <ul className="mt-3 flex flex-col gap-1 text-small text-muted">
              {rc.used.slice(0, 5).map((u, i) => (
                <li key={i} className="flex items-center gap-2">
                  <Icon name="check" size={16} />
                  <span>
                    One used {formatWhen(u.at, { style: "sentence" })}
                    {u.device ? ` on ${u.device}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {confirming && (
            <InlinePanel
              tone={confirming === "off" ? "warn" : "neutral"}
              title={confirming === "off" ? "Turn off two-step sign-in?" : "Make new recovery codes?"}
              description={
                confirming === "off"
                  ? "Your password alone will sign you in, and your recovery codes stop working."
                  : "Your current codes stop working straight away."
              }
              onClose={() => setConfirming(null)}
              className="mt-4"
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void prove(confirming);
                }}
              >
                <CodeProof
                  useRecovery={useRecovery}
                  setUseRecovery={(v) => {
                    setUseRecovery(v);
                    setError("");
                  }}
                  code={code}
                  setCode={(v) => {
                    setCode(v);
                    if (error) setError("");
                  }}
                  recovery={recovery}
                  setRecovery={(v) => {
                    setRecovery(v);
                    if (error) setError("");
                  }}
                  invalid={!!error}
                  disabled={!!busy}
                  shake={shake}
                  onComplete={(v) => void prove(confirming, v)}
                />
                {error && (
                  <Banner tone="bad" className="mt-3">
                    {error}
                  </Banner>
                )}
                <div className="mt-5 flex flex-wrap justify-end gap-2 max-sm:flex-col max-sm:items-stretch">
                  <Button type="button" variant="ghost" onClick={() => setConfirming(null)}>
                    Cancel
                  </Button>
                  <Button type="submit" variant={confirming === "off" ? "danger" : "default"} loading={busy === confirming}>
                    {confirming === "off" ? "Turn off" : "Make new codes"}
                  </Button>
                </div>
              </form>
            </InlinePanel>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line py-3">
            {status.required ? (
              <p className="flex-1 text-small text-muted">Two-step sign-in has to stay on for your account.</p>
            ) : (
              <>
                <p className="min-w-0 flex-1 basis-48 text-small text-muted">Turning it off needs a current code.</p>
                {confirming !== "off" && (
                  <Button size="sm" variant="ghost" type="button" onClick={() => openConfirm("off")} disabled={!!busy}>
                    Turn off
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
