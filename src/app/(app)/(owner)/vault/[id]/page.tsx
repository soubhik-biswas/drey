"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { api, errorText } from "@/client/api";
import { isKeptOpen, lockVault, useVaultKey } from "@/client/vault-store";
import { Banner, Button, Icon } from "@/components/ui";
import { UnlockCard } from "@/components/vault/UnlockCard";
import { VaultFiles } from "@/components/vault/VaultFiles";
import { VaultDoorSkeleton, VaultOpenSkeleton } from "@/components/vault/VaultWaiting";
import type { VaultDetail } from "@/components/vault/vault-client";

export default function VaultPage() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const key = useVaultKey(id);
  const [vault, setVault] = useState<VaultDetail | null>(null);
  const [error, setError] = useState<{ message: string; missing: boolean } | null>(null);

  const load = async () => {
    setError(null);
    try {
      setVault((await api<{ vault: VaultDetail }>(`/vaults/${id}`)).vault);
    } catch (err) {
      setError({ message: errorText(err), missing: (err as { status?: number }).status === 404 });
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(
    () => () => {
      if (!isKeptOpen(id)) lockVault(id);
    },
    [id],
  );

  return (
    <div className="page-wide pb-8">
      <nav aria-label="Back" className="mb-3 max-md:hidden">
        <Link href="/vault" className="hit-area relative inline-flex items-center gap-1 rounded-xs text-small text-muted hover:text-ink">
          <Icon name="chev-l" size={16} />
          All vaults
        </Link>
      </nav>
      {error && (
        <Banner
          tone="bad"
          action={
            error.missing ? (
              <Button size="sm" href="/vault">
                See your vaults
              </Button>
            ) : (
              <Button type="button" size="sm" icon="refresh" onClick={load}>
                Try again
              </Button>
            )
          }
        >
          {error.message}
        </Banner>
      )}
      {!vault && !error && (key ? <VaultOpenSkeleton label="Loading the vault" /> : <VaultDoorSkeleton label="Loading the vault" />)}
      {vault && !key && <UnlockCard vault={vault} onUnlocked={() => undefined} onUpdated={setVault} />}
      {vault && key && <VaultFiles vault={vault} vaultKey={key} onChange={setVault} />}
    </div>
  );
}
