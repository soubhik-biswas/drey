"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, ApiError, errorText } from "@/client/api";
import { formatBytes, formatWhen } from "@/client/format";
import { setUpVault } from "@/client/vault-crypto";
import { unlockVault, useOpenVaults } from "@/client/vault-store";
import { Badge, Banner, Button, Card, EmptyState, Field, Icon, Input, PageHeader, Select } from "@/components/ui";
import { CONNECT_HREF } from "@/components/shell/nav";
import { RecoveryKit } from "@/components/vault/RecoveryKit";
import { VaultListSkeleton } from "@/components/vault/VaultWaiting";
import { KitOpener } from "@/components/vault/KitOpener";
import { NewPassphrase } from "@/components/vault/UnlockCard";
import type { VaultDetail, VaultSummary } from "@/components/vault/vault-client";

type Storage = { id: number; name: string };
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

function CreateVault({ storage, first, onCreated, onCancel }: { storage: Storage[]; first: boolean; onCreated: (v: VaultDetail, code: string) => void; onCancel?: () => void }) {
  const [name, setName] = useState("Papers");
  const [bucket, setBucket] = useState(storage[0]?.id ?? 0);
  const [nameError, setNameError] = useState<string | null>(null);

  const save = async (passphrase: string) => {
    setNameError(null);
    const clean = name.trim();
    if (!clean) {
      setNameError("Give the vault a name.");
      throw new Error("Give the vault a name first.");
    }
    const setup = await setUpVault(passphrase);
    try {
      const r = await api<{ vault: VaultDetail }>("/vaults", { body: { bucket, name: clean, passphrase: setup.passphrase, recovery: setup.recovery } });
      unlockVault(r.vault.id, setup.vaultKey, false);
      onCreated(r.vault, setup.code);
    } catch (err) {
      if (err instanceof ApiError && err.code === "vault_name_taken") setNameError(err.message);
      throw err;
    }
  };

  return (
    <Card padding="lg" className="mx-auto w-full max-w-[520px] motion-safe:animate-rise-in">
      <div className="flex items-start gap-3">
        <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-md bg-vault-tint text-vault">
          <Icon name="vault" size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-h3 text-ink">{first ? "Keep private papers here" : "Add another"}</h2>
          <p className="mt-0.5 text-small text-muted">
            {first ? "Passports, wills, tax returns. " : ""}Files you add are encrypted on this device before they leave it. Drey and your storage only ever hold scrambled data.
          </p>
        </div>
      </div>
      <div className="mt-5 flex flex-col gap-4">
        <Field label="Name" hint="Shown on the unlock screen and the recovery kit." error={nameError}>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="off" />
        </Field>
        {storage.length > 1 && (
          <Field label="Storage" hint="Where the encrypted files are kept.">
            <Select block value={bucket} onChange={(e) => setBucket(Number(e.target.value))}>
              {storage.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Banner tone="warn" title="Drey can’t reset this passphrase">
          Only you know it. Next you’ll get a recovery kit, the one other way in. If you lose both, nobody can read these files, not even you.
        </Banner>
        <NewPassphrase onSave={save} saveLabel="Make the vault" busyLabel="Locking it up" />
        {onCancel && (
          <Button type="button" variant="ghost" block onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </Card>
  );
}

export default function VaultsPage() {
  const router = useRouter();
  const open = useOpenVaults();
  const [vaults, setVaults] = useState<VaultSummary[] | null>(null);
  const [storage, setStorage] = useState<Storage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [kit, setKit] = useState<{ vault: VaultDetail; code: string } | null>(null);

  const [retrying, setRetrying] = useState(false);

  // A failed load keeps its banner up while the next try runs.
  const load = async () => {
    try {
      const [v, b] = await Promise.all([api<{ vaults: VaultSummary[] }>("/vaults"), api<{ buckets: Storage[] }>("/buckets")]);
      setError(null);
      setVaults(v.vaults);
      setStorage(b.buckets.map((x) => ({ id: x.id, name: x.name })));
    } catch (err) {
      setError(errorText(err));
    }
  };

  useEffect(() => {
    void load();
  }, []);

  if (kit) {
    return (
      <div className="pb-8">
        <PageHeader title="Save your recovery kit" description={`${kit.vault.name} is ready and unlocked.`} />
        <RecoveryKit vault={kit.vault} code={kit.code} onDone={(v) => router.push(`/vault/${v.id}`)} />
      </div>
    );
  }

  const loading = !vaults && !error;
  const none = vaults?.length === 0;
  const noStorage = storage?.length === 0;

  return (
    <div className="page-form pb-8">
      <PageHeader
        title="Vault"
        description="Private folders encrypted in your browser with a passphrase only you know. Vault files can’t be shared."
        actions={
          vaults && vaults.length > 0 && !creating && !noStorage ? (
            <Button type="button" icon="plus" onClick={() => setCreating(true)}>
              New vault
            </Button>
          ) : undefined
        }
      />

      {error && (
        <Banner
          tone="bad"
          className="mb-4"
          action={
            <Button type="button" size="sm" icon="refresh" loading={retrying} onClick={() => (setRetrying(true), void load().finally(() => setRetrying(false)))}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}

      {loading && <VaultListSkeleton label="Loading vaults" />}

      {noStorage && (
        <EmptyState
          pose="searching"
          drawKey="vault-no-storage"
          title="Connect storage first"
          description="A vault keeps its encrypted files in your own storage, so Drey needs somewhere to put them."
          actions={
            <Button variant="primary" size="sm" href={CONNECT_HREF} icon="plus">
              Connect storage
            </Button>
          }
        />
      )}

      {storage && !noStorage && (none || creating) && (
        <div className="flex flex-col gap-4">
          <CreateVault
            storage={storage}
            first={!!none}
            onCancel={creating ? () => setCreating(false) : undefined}
            onCreated={(v, code) => {
              setCreating(false);
              setKit({ vault: v, code });
            }}
          />
        </div>
      )}

      {vaults && vaults.length > 0 && !creating && (
        <ul className="flex flex-col gap-3">
          {vaults.map((v) => {
            const unlocked = open.has(v.id);
            return (
              <li key={v.id}>
                <Link
                  href={`/vault/${v.id}`}
                  className="flex items-center gap-4 rounded-lg border border-line bg-surface p-4 transition-colors duration-(--duration-quick) ease-drey hover:bg-sunken md:p-5"
                >
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-md bg-vault-tint text-vault">
                    <Icon name={unlocked ? "unlock" : "vault"} size={22} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-h3 text-ink ellipsis">{v.name}</span>
                      {unlocked ? <Badge tone="ok" icon="unlock">Unlocked</Badge> : <Badge tone="vault" icon="locked">Locked</Badge>}
                      {!v.recoverySavedAt && <Badge tone="warn" icon="warning">Recovery kit not saved</Badge>}
                    </span>
                    <span className="mt-0.5 block text-small text-muted">
                      {plural(v.files, "file", "files")}
                      {v.files > 0 && ` · ${formatBytes(v.bytes)}`}
                      {v.storage && ` · in ${v.storage.name}`} · changed {formatWhen(v.updatedAt, { style: "sentence" })}
                    </span>
                  </span>
                  <Icon name="chev-r" size={18} className="text-muted" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {vaults && !creating && !noStorage && <KitOpener />}
    </div>
  );
}
