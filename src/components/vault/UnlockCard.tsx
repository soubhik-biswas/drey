"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { duration, gsap, reducedMotion } from "@/client/motion";
import {
  lockWithPassphrase,
  MIN_PASSPHRASE,
  normalizeRecoveryCode,
  RecoveryCodeError,
  unlockWithPassphrase,
  unlockWithRecovery,
  WrongSecretError,
} from "@/client/vault-crypto";
import { unlockVault } from "@/client/vault-store";
import { Banner, Button, Card, Checkbox, Field, Icon, IconButton, Input, Mascot, Textarea, toast } from "@/components/ui";
import type { VaultDetail } from "./vault-client";

function ShieldDoors({ onOpen }: { onOpen: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const opened = useRef(onOpen);
  opened.current = onOpen;

  useLayoutEffect(() => {
    const el = root.current;
    if (!el || reducedMotion()) {
      opened.current();
      return;
    }
    const left = el.querySelector("[data-door=left]");
    const right = el.querySelector("[data-door=right]");
    const tl = gsap
      .timeline({ onComplete: () => opened.current() })
      .fromTo(el, { autoAlpha: 0 }, { autoAlpha: 1, duration: duration.instant, ease: "drey" })
      .to(left, { rotateY: -100, duration: duration.sheet + 0.07, ease: "move" }, `+=${duration.instant / 2}`)
      .to(right, { rotateY: 100, duration: duration.sheet + 0.07, ease: "move" }, "<")
      .to(el, { autoAlpha: 0, duration: duration.instant, ease: "exit" }, `-=${duration.instant}`);
    return () => {
      tl.kill();
    };
  }, []);

  const half = "relative h-full w-1/2 overflow-hidden bg-vault-tint [backface-visibility:hidden]";
  const shield = "absolute top-1/2 size-[88px] -translate-y-1/2 rounded-full border-[1.5px] border-current bg-surface p-4 text-vault";
  return (
    <div ref={root} aria-hidden="true" className="invisible pointer-events-none absolute inset-0 z-10 flex overflow-hidden rounded-lg opacity-0 [perspective:1000px]">
      <span data-door="left" className={`${half} origin-left border-r border-vault/40`}>
        <span className={`${shield} -right-11`}>
          <Icon name="shield-check" size={54} />
        </span>
      </span>
      <span data-door="right" className={`${half} origin-right`}>
        <span className={`${shield} -left-11`}>
          <Icon name="shield-check" size={54} />
        </span>
      </span>
    </div>
  );
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

export function PassphraseInput({ value, onChange, autoFocus, autoComplete, inputRef }: { value: string; onChange: (v: string) => void; autoFocus?: boolean; autoComplete: string; inputRef?: React.Ref<HTMLInputElement> }) {
  const [show, setShow] = useState(false);
  return (
    <Input
      ref={inputRef}
      type={show ? "text" : "password"}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      autoFocus={autoFocus}
      autoComplete={autoComplete}
      spellCheck={false}
      autoCapitalize="off"
      className="pr-1"
      end={<IconButton icon={show ? "eye-off" : "eye"} label={show ? "Hide passphrase" : "Show passphrase"} dense variant="ghost" tooltip={false} onClick={() => setShow(!show)} />}
    />
  );
}

export function NewPassphrase({ onSave, saveLabel, busyLabel, variant = "primary" }: { onSave: (passphrase: string) => Promise<void>; saveLabel: string; busyLabel: string; variant?: "primary" | "default" }) {
  const [pass, setPass] = useState("");
  const [again, setAgain] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const short = pass.length < MIN_PASSPHRASE;
  const mismatch = again !== pass;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (short || mismatch) return;
    setBusy(true);
    setError(null);
    try {
      await onSave(pass);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <Field label="New passphrase" hint={`At least ${MIN_PASSPHRASE} characters. A few unrelated words are easy to remember and hard to guess.`} error={tried && short ? `Use at least ${MIN_PASSPHRASE} characters.` : undefined}>
        <PassphraseInput value={pass} onChange={setPass} autoComplete="new-password" autoFocus />
      </Field>
      <Field label="Type it again" error={tried && !short && mismatch ? "The two passphrases don’t match." : undefined}>
        <PassphraseInput value={again} onChange={setAgain} autoComplete="new-password" />
      </Field>
      {error && (
        <Banner tone="bad" action={<Button size="sm" icon="refresh">Try again</Button>}>
          {error}
        </Banner>
      )}
      <Button variant={variant} size={variant === "primary" ? "lg" : "default"} block={variant === "primary"} loading={busy} className={variant === "primary" ? undefined : "self-start"}>
        {busy ? busyLabel : saveLabel}
      </Button>
    </form>
  );
}

export function UnlockCard({ vault, onUnlocked, onUpdated }: { vault: VaultDetail; onUnlocked: () => void; onUpdated: (v: VaultDetail) => void }) {
  const [mode, setMode] = useState<"passphrase" | "recovery" | "reset">("passphrase");
  const [pass, setPass] = useState("");
  const [code, setCode] = useState("");
  const [keep, setKeep] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recovered, setRecovered] = useState<CryptoKey | null>(null);
  const [opening, setOpening] = useState<(() => void) | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const passRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setError(null);
  }, [mode]);

  const shake = () => {
    if (!card.current || reducedMotion()) return;
    gsap.fromTo(card.current, { x: 0 }, { keyframes: { x: [-8, 7, -5, 3, 0] }, duration: 0.3, ease: "power1.out" });
  };

  const unlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pass) {
      setError("Type the vault passphrase.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const key = await unlockWithPassphrase(vault.locks, pass);
      setPass("");
      setOpening(() => () => {
        unlockVault(vault.id, key, keep);
        onUnlocked();
      });
    } catch (err) {
      setError(err instanceof WrongSecretError ? `That passphrase doesn’t open ${vault.name}. Check caps lock and try again.` : errorText(err));
      shake();
      passRef.current?.select();
    } finally {
      setBusy(false);
    }
  };

  const useCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      normalizeRecoveryCode(code);
      const key = await unlockWithRecovery(vault.locks.recovery, code);
      setRecovered(key);
      setCode("");
      setMode("reset");
    } catch (err) {
      setError(
        err instanceof RecoveryCodeError
          ? err.message
          : err instanceof WrongSecretError
            ? `That recovery code doesn’t open ${vault.name}. It may be from an older kit.`
            : errorText(err),
      );
      shake();
    } finally {
      setBusy(false);
    }
  };

  const reset = async (passphrase: string) => {
    if (!recovered) return;
    const lock = await lockWithPassphrase(recovered, passphrase);
    const r = await api<{ vault: VaultDetail }>(`/vaults/${vault.id}/passphrase`, { body: lock });
    toast.ok(`New passphrase saved for ${vault.name}`);
    setOpening(() => () => {
      unlockVault(vault.id, recovered, keep);
      onUpdated(r.vault);
      onUnlocked();
    });
  };

  return (
    <div className="paper-dots -mx-4 rounded-none px-4 py-8 md:mx-0 md:rounded-xl md:py-12">
      <div ref={card} className="mx-auto w-full max-w-[480px]">
        <Card padding="lg" className="relative shadow-md">
          {opening && <ShieldDoors onOpen={opening} />}
          {opening && (
            <p role="status" className="sr-only">
              Unlocked {vault.name}
            </p>
          )}
          <div className="flex flex-col items-center text-center">
            <Mascot pose={mode === "passphrase" ? "guarding" : "locked"} size={90} drawKey={`vault-${vault.id}`} />
            <h1 className="mt-1.5 text-h2 text-ink">{mode === "reset" ? "Set a new passphrase" : `Unlock ${vault.name}`}</h1>
            <p className="mt-1 text-body-lg text-muted">
              {mode === "reset" ? `The recovery code worked. Choose a passphrase you’ll use from now on.` : `${plural(vault.files, "file", "files")} · locked on this device`}
            </p>
          </div>

          {mode === "passphrase" && (
            <form onSubmit={unlock} className="mt-5 flex flex-col" noValidate>
              <Field
                label="Passphrase"
                error={error}
                fix={
                  error && error.startsWith("That passphrase") ? (
                    <Button type="button" size="sm" variant="ghost" onClick={() => setMode("recovery")}>
                      Use the recovery kit
                    </Button>
                  ) : undefined
                }
              >
                <PassphraseInput value={pass} onChange={setPass} autoFocus autoComplete="current-password" inputRef={passRef} />
              </Field>
              <div className="mt-3">
                <Checkbox checked={keep} onCheckedChange={setKeep} label="Keep it open for 15 minutes" description="Otherwise it locks after 5 minutes without activity, or when you leave the vault." />
              </div>
              <Button variant="primary" size="lg" block loading={busy || !!opening} className="mt-4" icon="unlock">
                {busy || opening ? "Unlocking" : "Unlock"}
              </Button>
              <p className="mt-3 text-center text-small">
                <button type="button" className="hit-area relative rounded-xs text-link underline underline-offset-3" onClick={() => setMode("recovery")}>
                  Use the vault recovery kit
                </button>
              </p>
            </form>
          )}

          {mode === "recovery" && (
            <form onSubmit={useCode} className="mt-5 flex flex-col" noValidate>
              <Field label="Recovery code" hint="It’s on the kit you printed or downloaded, and starts with VLT1. Dashes and spaces don’t matter." error={error}>
                <Textarea
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  rows={3}
                  autoFocus
                  spellCheck={false}
                  autoCapitalize="characters"
                  autoComplete="off"
                  className="font-mono tracking-[0.04em] uppercase"
                />
              </Field>
              <Button variant="primary" size="lg" block loading={busy} className="mt-4">
                {busy ? "Checking" : "Use the recovery code"}
              </Button>
              <p className="mt-3 text-center text-small">
                <button type="button" className="hit-area relative rounded-xs text-link underline underline-offset-3" onClick={() => setMode("passphrase")}>
                  Use the passphrase instead
                </button>
              </p>
            </form>
          )}

          {mode === "reset" && (
            <div className="mt-5">
              <NewPassphrase onSave={reset} saveLabel="Save and unlock" busyLabel="Saving" />
            </div>
          )}
        </Card>
        <p className="mt-4 text-center text-small text-muted">
          Drey never sees this passphrase. If you lose it and the recovery kit, nobody can read these files, not even you.
        </p>
      </div>
    </div>
  );
}
