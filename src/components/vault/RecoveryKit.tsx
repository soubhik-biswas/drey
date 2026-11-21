"use client";

import { useEffect, useRef, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatDate, formatDay } from "@/client/format";
import { gsap, reducedMotion } from "@/client/motion";
import { recoveryCodeLines } from "@/client/vault-crypto";
import { Banner, Button, Card, Checkbox, toast } from "@/components/ui";
import { saveBlob, type VaultDetail } from "./vault-client";

function kitText(vaultName: string, dreyName: string, code: string, madeAt: number) {
  return [
    `DREY VAULT RECOVERY KIT`,
    ``,
    `Vault: ${vaultName}`,
    `Drey: ${dreyName}`,
    `Made: ${formatDay(madeAt)}`,
    ``,
    `Recovery code:`,
    ...recoveryCodeLines(code),
    ``,
    `This code is the only other way into ${vaultName} besides its passphrase.`,
    `If you lose both, nobody can read the files in this vault. Not Drey, not your storage provider, not you.`,
    `Keep it offline, like a printed copy in a drawer. Anyone with this code and access to your Drey can open the vault.`,
    ``,
    `To use it: open the vault in Drey, choose "Use the vault recovery kit", type the code, then set a new passphrase.`,
    ``,
    `Each file you add from now on also carries its own lock in your storage, under .drey/vault/.`,
    `If Drey's records are ever lost, download that file, go to Vault in Drey, choose "Open a file with only the recovery kit" and type this code.`,
  ].join("\n");
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function printKit(vaultName: string, dreyName: string, code: string, madeAt: number) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;right:0;bottom:0";
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(
    `<!doctype html><html><head><meta charset="utf-8"><title>Vault recovery kit</title><style>body{font:14px/1.5 Inter,system-ui,sans-serif;color:#141b2b;margin:48px}h1{font-size:22px;margin:0 0 4px}.code{font:600 18px/1.9 ui-monospace,Menlo,monospace;border:1.5px solid #141b2b;border-radius:12px;padding:16px 20px;margin:20px 0;letter-spacing:.04em}p{max-width:520px}</style></head><body><h1>Vault recovery kit</h1><p><b>${escapeHtml(vaultName)} · ${escapeHtml(dreyName)}</b><br>Made ${escapeHtml(formatDay(madeAt))}</p><div class="code">${recoveryCodeLines(code).map(escapeHtml).join("<br>")}</div><p>This code is the only other way into ${escapeHtml(vaultName)} besides its passphrase. If you lose both, nobody can read these files: not Drey, not your storage provider, not you.</p><p>Keep this page somewhere safe and offline, like a drawer with your passport.</p></body></html>`,
  );
  doc.close();
  const win = frame.contentWindow!;
  const done = () => setTimeout(() => frame.remove(), 1000);
  win.addEventListener("afterprint", done, { once: true });
  win.focus();
  win.print();
  setTimeout(done, 60_000);
}

export function RecoveryKit({ vault, code, onDone, doneLabel = "Open the vault" }: { vault: VaultDetail; code: string; onDone: (v: VaultDetail) => void; doneLabel?: string }) {
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stamp = useRef<HTMLSpanElement>(null);
  const madeAt = vault.recoveryMadeAt;

  useEffect(() => {
    if (!stamp.current || reducedMotion()) return;
    const t = gsap.fromTo(stamp.current, { scale: 1.25, rotate: -14, autoAlpha: 0 }, { scale: 1, rotate: -6, autoAlpha: 1, duration: 0.2, ease: "mascot", delay: 0.1 });
    return () => {
      t.kill();
    };
  }, []);

  const download = () => {
    saveBlob(new Blob([kitText(vault.name, vault.dreyName, code, madeAt)], { type: "text/plain;charset=utf-8" }), `Drey vault recovery kit - ${vault.name.replace(/[\\/:*?"<>|]/g, "")}.txt`);
    toast.ok("Recovery kit downloaded");
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(recoveryCodeLines(code).join("\n"));
      toast.ok("Recovery code copied");
    } catch {
      toast.error("Couldn't copy. Select the code and copy it by hand.");
    }
  };

  const finish = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ vault: VaultDetail }>(`/vaults/${vault.id}/recovery/saved`, { body: {} });
      onDone(r.vault);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card padding="lg" className="mx-auto w-full max-w-[480px] shadow-md motion-safe:animate-rise-in">
      <h2 className="text-h2 text-ink">Vault recovery kit</h2>
      <p className="mt-1 text-body-lg text-muted">This is the only other way into {vault.name}. Print it or download it, and keep it with your passport.</p>
      <div className="relative mt-4 rounded-lg border border-line bg-paper p-[18px]">
        <span
          ref={stamp}
          aria-hidden
          className="absolute top-3 right-3.5 -rotate-6 rounded-sm border-[1.5px] border-current px-2 py-0.5 text-label font-bold tracking-[0.12em] text-vault uppercase"
        >
          Vault
        </span>
        <p className="pr-20 font-semibold text-ink">
          {vault.name} · {vault.dreyName}
        </p>
        <p className="mt-3 font-mono text-[15px] leading-[1.8] font-semibold tracking-[0.04em] break-all text-ink" aria-label={`Recovery code: ${recoveryCodeLines(code).join(", ")}`}>
          {recoveryCodeLines(code).map((l) => (
            <span key={l} className="block">
              {l}
            </span>
          ))}
        </p>
        <p className="mt-2 text-caption text-muted">Made {formatDate(madeAt)}</p>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" size="sm" icon="doc" onClick={() => printKit(vault.name, vault.dreyName, code, madeAt)}>
          Print
        </Button>
        <Button type="button" size="sm" icon="copy" onClick={copy}>
          Copy
        </Button>
      </div>
      <p className="mt-4 text-small text-muted">
        If you lose both your passphrase and this kit, nobody can read the files in {vault.name}. Not Drey, not your storage provider, not you.
      </p>
      <div className="mt-4">
        <Checkbox checked={saved} onCheckedChange={setSaved} label="I’ve saved it somewhere safe" />
      </div>
      {error && (
        <Banner
          tone="bad"
          className="mt-3"
          action={
            <Button type="button" size="sm" icon="refresh" onClick={finish}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}
      <div className="mt-4 flex flex-col gap-2 max-md:flex-col-reverse">
        <Button type="button" variant="primary" size="lg" block icon="download" onClick={download}>
          Download the kit
        </Button>
        <Button type="button" block disabled={!saved} loading={busy} onClick={finish}>
          {doneLabel}
        </Button>
      </div>
      {!saved && <p className="mt-2 text-center text-small text-muted">Tick the box once the kit is somewhere safe.</p>}
    </Card>
  );
}
