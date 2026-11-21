"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { errorText } from "@/client/api";
import { formatBytes } from "@/client/format";
import { vaultKey as touchVault } from "@/client/vault-store";
import { Banner, Button, InlinePanel, Progress, toast } from "@/components/ui";
import { needsUpgrade, upgradeInVault, type OpenFile, type SealedFile, type UpgradePhase, type VaultDetail } from "./vault-client";

type Status = "idle" | "running" | "paused" | "error" | "done";
type Current = { name: string; position: number; count: number } & UpgradePhase;

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

const PHASE_WORDS: Record<UpgradePhase["phase"], string> = {
  reading: "Decrypting",
  encrypting: "Encrypting again",
  uploading: "Saving to your storage",
  updating: "Adding the new kit’s lock",
};

export function useVaultUpgrade(vault: VaultDetail, key: CryptoKey, files: OpenFile[] | null, onFile: (f: SealedFile) => void) {
  const [status, setStatus] = useState<Status>("idle");
  const [current, setCurrent] = useState<Current | null>(null);
  const [error, setError] = useState<{ file: OpenFile; message: string } | null>(null);
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set());
  const ctrl = useRef<AbortController | null>(null);
  const onFileRef = useRef(onFile);
  onFileRef.current = onFile;

  const queue = (files ?? []).filter((f) => !f.unreadable && needsUpgrade(f, vault.recoveryMadeAt) && !skipped.has(f.id));
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const sig = queue.map((f) => f.id).join(",");

  const run = useCallback(async () => {
    const list = [...queueRef.current];
    if (!list.length) return;
    const c = new AbortController();
    ctrl.current = c;
    setStatus("running");
    setError(null);
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      setCurrent({ name: f.name, position: i, count: list.length, phase: (f.format ?? 1) < 2 ? "reading" : "updating", done: 0, total: f.size });
      try {
        const next = await upgradeInVault(vault.id, key, vault.locks.recovery, f, (p) => {
          touchVault(vault.id);
          setCurrent({ name: f.name, position: i, count: list.length, ...p });
        }, c.signal);
        onFileRef.current(next);
      } catch (err) {
        if ((err as Error).name === "AbortError" || c.signal.aborted) {
          setStatus("paused");
          return;
        }
        setError({ file: f, message: errorText(err) });
        setStatus("error");
        return;
      }
    }
    ctrl.current = null;
    setCurrent(null);
    setStatus("done");
    toast.ok(`${plural(list.length, "file", "files")} updated`, { description: "The recovery kit alone now opens every file in this vault." });
  }, [vault.id, vault.locks.recovery, key]);

  // Starts on unlock, and again when a new recovery kit leaves files behind.
  useEffect(() => {
    if (!files || !sig || status === "running" || status === "paused" || status === "error") return;
    void run();
  }, [files, sig, status, run]);

  useEffect(() => () => ctrl.current?.abort(), []);

  return {
    status,
    current,
    error,
    left: queue.length,
    pause: () => ctrl.current?.abort(),
    resume: () => void run(),
    skip: () => {
      if (!error) return;
      setSkipped((s) => new Set(s).add(error.file.id));
      setError(null);
      setStatus("idle");
    },
    dismiss: () => setStatus("idle"),
  };
}

export function VaultUpgradePanel({ vaultName, upgrade }: { vaultName: string; upgrade: ReturnType<typeof useVaultUpgrade> }) {
  const { status, current, error, left } = upgrade;
  if (status === "running" && current) {
    const pct = current.total ? Math.round((current.done / current.total) * 100) : 0;
    return (
      <InlinePanel
        tone="info"
        icon="shield-check"
        title="Updating older files for the recovery kit"
        description={`So every file in ${vaultName} opens with the recovery kit alone. It happens on this device, so keep the vault open; if you leave, it carries on next time you unlock.`}
        footer={
          <Button type="button" icon="pause" onClick={upgrade.pause}>
            Pause
          </Button>
        }
      >
        <div role="status" aria-live="polite" className="flex flex-col gap-2">
          <p className="text-small text-ink tnum">
            <span className="font-semibold">
              {current.position + 1} of {current.count}
            </span>{" "}
            · {current.name} · {PHASE_WORDS[current.phase]}
            {current.phase === "updating" ? "" : ` · ${pct}%${current.total > 1 ? ` of ${formatBytes(current.total)}` : ""}`}
          </p>
          <Progress value={current.phase === "updating" ? null : pct} label={`Updating ${current.name}`} />
        </div>
      </InlinePanel>
    );
  }
  if (status === "paused") {
    return (
      <Banner
        tone="neutral"
        title="Updating older files is paused"
        action={
          <Button type="button" size="sm" icon="play" onClick={upgrade.resume}>
            Carry on
          </Button>
        }
      >
        {plural(left, "file still needs", "files still need")} updating before the recovery kit alone opens {left === 1 ? "it" : "them"}. It carries on next time you unlock, too.
      </Banner>
    );
  }
  if (status === "error" && error) {
    return (
      <Banner
        tone="bad"
        title={`Couldn’t update ${error.file.name}`}
        action={
          <span className="flex flex-wrap gap-2">
            <Button type="button" size="sm" icon="refresh" onClick={upgrade.resume}>
              Try again
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={upgrade.skip}>
              Skip it for now
            </Button>
          </span>
        }
      >
        {error.message} The file is safe and still opens here in Drey.
      </Banner>
    );
  }
  if (status === "done") {
    return (
      <Banner tone="ok" title="Every file is up to date" onDismiss={upgrade.dismiss}>
        The recovery kit alone now opens every file in {vaultName}, even a copy taken straight from your storage.
      </Banner>
    );
  }
  return null;
}
