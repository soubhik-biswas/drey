"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, errorText } from "@/client/api";
import { formatBytes, formatShortDate, formatWhen } from "@/client/format";
import { lockWithPassphrase, lockWithRecovery } from "@/client/vault-crypto";
import { lockMinutes, lockVault, vaultKey as touchVault } from "@/client/vault-store";
import {
  Badge,
  Banner,
  Button,
  ConfirmDialog,
  EmptyState,
  Fab,
  Field,
  FileName,
  Icon,
  IconButton,
  InlinePanel,
  Input,
  Menu,
  PageHeader,
  Progress,
  Sheet,
  Spinner,
  Table,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from "@/components/ui";
import { RecoveryKit } from "./RecoveryKit";
import { useVaultUpgrade, VaultUpgradePanel } from "./VaultUpgrade";
import { NewPassphrase } from "./UnlockCard";
import { VaultFilesSkeleton } from "./VaultWaiting";
import {
  addToVault,
  MAX_VAULT_FILE,
  openFiles,
  readFromVault,
  renameInVault,
  saveBlob,
  type OpenFile,
  type Phase,
  type SealedFile,
  type VaultDetail,
  type VaultSummary,
} from "./vault-client";

const COLUMNS = "minmax(0,1fr) 110px 130px 88px";
const PHONE_COLUMNS = "minmax(0,1fr) 48px";
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

type Job = { id: string; file: File; phase: Phase["phase"] | "error"; done: number; total: number; error?: string; ctrl: AbortController };
type Preview = { file: OpenFile; url: string | null; blob: Blob | null; done: number; error: string | null; text?: string };
type Panel = "passphrase" | "kit-offer" | "recovery" | "delete" | "rename" | null;

function previewKind(f: OpenFile): "image" | "video" | "audio" | "pdf" | "text" | null {
  const t = f.type;
  const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
  if (t.startsWith("image/") && t !== "image/heic" && t !== "image/heif") return "image";
  if (t.startsWith("video/")) return "video";
  if (t.startsWith("audio/")) return "audio";
  if (t === "application/pdf" || ext === "pdf") return "pdf";
  if (t.startsWith("text/") || ["txt", "md", "csv", "json", "log"].includes(ext)) return "text";
  return null;
}

export function VaultFiles({ vault, vaultKey, onChange }: { vault: VaultDetail; vaultKey: CryptoKey; onChange: (v: VaultDetail) => void }) {
  const router = useRouter();
  const [files, setFiles] = useState<OpenFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [kit, setKit] = useState<string | null>(null);
  const [remove, setRemove] = useState<OpenFile | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ file: OpenFile; name: string; error: string | null } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const previewCtrl = useRef<AbortController | null>(null);
  const upgrade = useVaultUpgrade(vault, vaultKey, files, (next) => setFiles((all) => (all ?? []).map((f) => (f.id === next.id ? { ...f, ...next } : f))));

  // The list carries the counts without the vault's locks, so a refresh never spends a key fetch.
  const refreshVault = async () => {
    try {
      const fresh = (await api<{ vaults: VaultSummary[] }>("/vaults")).vaults.find((v) => v.id === vault.id);
      if (fresh) onChange({ ...vault, ...fresh });
    } catch {}
  };

  const load = async () => {
    setError(null);
    try {
      const r = await api<{ files: SealedFile[] }>(`/vaults/${vault.id}/files`);
      setFiles(await openFiles(vaultKey, r.files));
    } catch (err) {
      setError(errorText(err));
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vault.id, vaultKey]);

  const jobsRef = useRef<Job[]>([]);
  useEffect(() => {
    jobsRef.current = jobs;
  }, [jobs]);

  // Locking the vault stops any work still using its key.
  useEffect(
    () => () => {
      previewCtrl.current?.abort();
      for (const j of jobsRef.current) j.ctrl.abort();
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (preview?.url) URL.revokeObjectURL(preview.url);
    };
  }, [preview?.url]);

  const patchJob = (id: string, patch: Partial<Job>) => {
    touchVault(vault.id);
    setJobs((all) => all.map((j) => (j.id === id ? { ...j, ...patch } : j)));
  };

  const runJob = async (job: Job) => {
    try {
      const sealed = await addToVault(vault.id, vaultKey, vault.locks.recovery, job.file, (p) => patchJob(job.id, { phase: p.phase, done: p.done, total: p.total }), job.ctrl.signal);
      const [opened] = await openFiles(vaultKey, [sealed]);
      setFiles((all) => [opened, ...(all ?? [])]);
      setJobs((all) => all.filter((j) => j.id !== job.id));
      void refreshVault();
    } catch (err) {
      if ((err as Error).name === "AbortError") {
        setJobs((all) => all.filter((j) => j.id !== job.id));
        return;
      }
      patchJob(job.id, { phase: "error", error: errorText(err) });
    }
  };

  const add = (list: FileList | null) => {
    const picked = Array.from(list ?? []);
    if (input.current) input.current.value = "";
    const tooBig = picked.filter((f) => f.size > MAX_VAULT_FILE);
    if (tooBig.length) toast.error(`${plural(tooBig.length, "file is", "files are")} over 2 GB and can’t go in the vault.`);
    const next = picked.filter((f) => f.size <= MAX_VAULT_FILE).map((file) => ({ id: crypto.randomUUID(), file, phase: "encrypting" as const, done: 0, total: file.size, ctrl: new AbortController() }));
    if (!next.length) return;
    setJobs((all) => [...all, ...next]);
    void (async () => {
      for (const j of next) await runJob(j);
    })();
  };

  const retry = (job: Job) => {
    const fresh = { ...job, phase: "encrypting" as const, done: 0, error: undefined, ctrl: new AbortController() };
    setJobs((all) => all.map((j) => (j.id === job.id ? fresh : j)));
    void runJob(fresh);
  };

  const openPreview = async (file: OpenFile) => {
    previewCtrl.current?.abort();
    const ctrl = new AbortController();
    previewCtrl.current = ctrl;
    setPreview({ file, url: null, blob: null, done: 0, error: null });
    try {
      const blob = await readFromVault(vault.id, vaultKey, file, (done) => setPreview((p) => (p && p.file.id === file.id ? { ...p, done } : p)), ctrl.signal);
      const kind = previewKind(file);
      const text = kind === "text" ? (await blob.slice(0, 512 * 1024).text()) : undefined;
      if (ctrl.signal.aborted) return;
      setPreview((p) => (p && p.file.id === file.id ? { ...p, blob, url: kind && kind !== "text" ? URL.createObjectURL(blob) : null, text } : p));
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setPreview((p) => (p && p.file.id === file.id ? { ...p, error: errorText(err) } : p));
    }
  };

  const download = async (file: OpenFile) => {
    if (preview?.file.id === file.id && preview.blob) {
      saveBlob(preview.blob, file.name);
      return;
    }
    const id = toast.busy(`Decrypting ${file.name}`);
    try {
      const blob = await readFromVault(vault.id, vaultKey, file, () => {});
      saveBlob(blob, file.name);
      toast.update(id, `Downloaded ${file.name}`, { tone: "ok" });
    } catch (err) {
      toast.update(id, `Couldn’t download ${file.name}`, { tone: "bad", description: errorText(err), action: { label: "Retry", onClick: () => void download(file) } });
    }
  };

  const removeFile = async (file: OpenFile) => {
    await api(`/vaults/${vault.id}/files/${file.id}`, { method: "DELETE" });
    setFiles((all) => (all ?? []).filter((f) => f.id !== file.id));
    if (preview?.file.id === file.id) setPreview(null);
    toast.ok(`Removed ${file.name} from ${vault.name}`);
    void refreshVault();
  };

  const startRename = (file: OpenFile) => {
    setRenaming({ file, name: file.name, error: null });
    setPanel("rename");
  };

  const saveRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renaming) return;
    const name = renaming.name.trim();
    if (!name) {
      setRenaming({ ...renaming, error: "Give the file a name." });
      return;
    }
    if (name === renaming.file.name) {
      setPanel(null);
      return;
    }
    setBusy("rename");
    try {
      touchVault(vault.id);
      const next = await renameInVault(vault.id, vaultKey, renaming.file, name);
      setFiles((all) => (all ?? []).map((f) => (f.id === next.id ? next : f)));
      setPreview((p) => (p && p.file.id === next.id ? { ...p, file: next } : p));
      setPanel(null);
      setRenaming(null);
      toast.ok(`Renamed to ${next.name}`);
    } catch (err) {
      setRenaming((r) => (r ? { ...r, error: errorText(err) } : r));
    } finally {
      setBusy(null);
    }
  };

  const changePassphrase = async (passphrase: string) => {
    const lock = await lockWithPassphrase(vaultKey, passphrase);
    const r = await api<{ vault: VaultDetail }>(`/vaults/${vault.id}/passphrase`, { body: lock });
    onChange(r.vault);
    setPanel("kit-offer");
    toast.ok("New passphrase saved", { description: "Every file still opens; only the lock on the vault changed." });
  };

  const newKit = async () => {
    setBusy("kit");
    try {
      const { code, lock } = await lockWithRecovery(vaultKey);
      const r = await api<{ vault: VaultDetail }>(`/vaults/${vault.id}/recovery`, { body: lock });
      onChange(r.vault);
      setPanel(null);
      setKit(code);
    } catch (err) {
      toast.error("Couldn’t make a new recovery kit", { description: errorText(err), action: { label: "Retry", onClick: () => void newKit() } });
    } finally {
      setBusy(null);
    }
  };

  const deleteVault = async () => {
    setBusy("delete");
    try {
      await api(`/vaults/${vault.id}`, { method: "DELETE" });
      lockVault(vault.id);
      toast.ok(`Deleted ${vault.name}`);
      router.push("/vault");
    } catch (err) {
      toast.error(`Couldn’t delete ${vault.name}`, { description: errorText(err), action: { label: "Retry", onClick: () => void deleteVault() } });
    } finally {
      setBusy(null);
    }
  };

  if (kit) {
    return (
      <div>
        <PageHeader title="Save your new recovery kit" description="The old kit no longer opens this vault." />
        <RecoveryKit vault={vault} code={kit} doneLabel={`Back to ${vault.name}`} onDone={(v) => (onChange(v), setKit(null))} />
      </div>
    );
  }

  const minutes = lockMinutes(vault.id);
  const count = files?.length ?? vault.files;
  const working = jobs.filter((j) => j.phase !== "error").length;

  return (
    <div>
      <input ref={input} type="file" multiple hidden tabIndex={-1} aria-hidden="true" onChange={(e) => add(e.target.files)} />
      <PageHeader
        title={vault.name}
        description={`${plural(count, "file", "files")}${vault.bytes ? ` · ${formatBytes(vault.bytes)}` : ""} · unlocked on this device`}
        actions={
          <>
            <Button type="button" icon="locked" onClick={() => lockVault(vault.id)}>
              Lock now
            </Button>
            <Menu
              align="end"
              trigger={<IconButton icon="more" label="More vault options" variant="outline" />}
              items={[
                { label: "Change passphrase", icon: "key-lock", onSelect: () => setPanel("passphrase") },
                { label: "Make a new recovery kit", icon: "shield-check", onSelect: () => setPanel("recovery") },
                "separator",
                { label: `Delete ${vault.name}…`, icon: "trash", danger: true, onSelect: () => setPanel("delete") },
              ]}
            />
            <Button type="button" variant="primary" icon="plus" className="max-md:hidden" onClick={() => input.current?.click()}>
              Add files
            </Button>
          </>
        }
      />

      <p className="-mt-3 mb-4 flex items-start gap-2 text-small text-muted max-sm:-mt-1">
        <Icon name="shield-check" size={16} className="mt-0.5 shrink-0 text-vault" />
        <span>
          Encrypted on this device before upload. Locks after {minutes} minutes without activity{minutes === 5 ? " or when you leave the vault" : ""}. Vault files can’t be shared.
        </span>
      </p>

      <div className="mb-4 flex flex-col gap-3">
        {!vault.recoverySavedAt && panel !== "recovery" && (
          <Banner
            tone="warn"
            title="No recovery kit saved yet"
            action={
              <Button type="button" size="sm" icon="shield-check" onClick={() => setPanel("recovery")}>
                Make a recovery kit
              </Button>
            }
          >
            If you forget the passphrase without one, the files in {vault.name} are gone for good.
          </Banner>
        )}
        {error && (
          <Banner
            tone="bad"
            action={
              <Button type="button" size="sm" icon="refresh" onClick={load}>
                Try again
              </Button>
            }
          >
            {error}
          </Banner>
        )}
        {panel === "rename" && renaming && (
          <InlinePanel
            title={`Rename ${renaming.file.name}`}
            description="The new name is encrypted on this device before it’s saved. A copy opened with only the recovery kit keeps the name it was added with."
            icon="rename"
            onClose={() => setPanel(null)}
          >
            <form onSubmit={saveRename} className="flex max-w-[440px] flex-col gap-4" noValidate>
              <Field label="New name" error={renaming.error ?? undefined}>
                <Input autoFocus value={renaming.name} onChange={(e) => setRenaming({ ...renaming, name: e.target.value, error: null })} />
              </Field>
              <div className="flex justify-end gap-2 max-sm:flex-col-reverse max-sm:items-stretch">
                <Button type="button" onClick={() => setPanel(null)}>
                  Cancel
                </Button>
                <Button type="submit" icon="rename" loading={busy === "rename"}>
                  {busy === "rename" ? "Renaming" : "Rename"}
                </Button>
              </div>
            </form>
          </InlinePanel>
        )}
        {panel === "passphrase" && (
          <InlinePanel title="Change the passphrase" description="Files stay as they are. Only the lock on this vault changes, and the old passphrase stops working." icon="key-lock" onClose={() => setPanel(null)}>
            <div className="max-w-[440px]">
              <NewPassphrase onSave={changePassphrase} saveLabel="Save the new passphrase" busyLabel="Saving" variant="default" />
            </div>
          </InlinePanel>
        )}
        {panel === "kit-offer" && (
          <InlinePanel
            tone="ok"
            title="Passphrase changed. Make a new recovery kit too?"
            description="Your recovery kit still opens this vault and every file in it, because it has its own lock. If someone may have seen the old kit, make a new one: the old kit stops working, and Drey updates each file so the new kit opens it on its own."
            icon="shield-check"
            onClose={() => setPanel(null)}
            footer={
              <>
                <Button type="button" onClick={() => setPanel(null)}>
                  Keep my kit
                </Button>
                <Button type="button" icon="shield-check" loading={busy === "kit"} onClick={newKit}>
                  {busy === "kit" ? "Making the kit" : "Make a new kit"}
                </Button>
              </>
            }
          />
        )}
        {panel !== "kit-offer" && <VaultUpgradePanel vaultName={vault.name} upgrade={upgrade} />}
        {panel === "recovery" && (
          <InlinePanel
            title="Make a new recovery kit?"
            description="You’ll get a new recovery code to print or download, and older kits stop opening this vault. Drey then updates each file so the new kit opens it on its own, even a copy taken straight from your storage."
            icon="shield-check"
            onClose={() => setPanel(null)}
            footer={
              <>
                <Button type="button" onClick={() => setPanel(null)}>
                  Not now
                </Button>
                <Button type="button" icon="shield-check" loading={busy === "kit"} onClick={newKit}>
                  {busy === "kit" ? "Making the kit" : "Make the new kit"}
                </Button>
              </>
            }
          />
        )}
        {panel === "delete" && (
          <InlinePanel
            tone="bad"
            icon="trash"
            title={`Delete ${vault.name} and ${plural(count, "file", "files")}?`}
            description="Drey removes every encrypted file and its older versions from your storage. Nobody can bring them back, not even you."
            onClose={() => setPanel(null)}
            footer={
              <>
                <Button type="button" onClick={() => setPanel(null)}>
                  Keep the vault
                </Button>
                <Button type="button" variant="danger" icon="trash" loading={busy === "delete"} onClick={deleteVault}>
                  {busy === "delete" ? "Deleting" : `Delete ${vault.name}`}
                </Button>
              </>
            }
          />
        )}
      </div>

      {jobs.length > 0 && (
        <ul aria-label="Adding to the vault" className="mb-4 flex flex-col overflow-hidden rounded-lg border border-line bg-surface">
          {jobs.map((j) => {
            const pct = j.total ? Math.round((j.done / j.total) * 100) : 100;
            return (
              <li key={j.id} className="flex items-center gap-3 border-t border-line px-4 py-3 first:border-t-0">
                <div className="min-w-0 flex-1">
                  <FileName name={j.file.name} sub={j.phase === "error" ? undefined : `${j.phase === "encrypting" ? "Encrypting" : "Uploading"} · ${pct}% of ${formatBytes(j.file.size)}`} />
                  {j.phase === "error" ? (
                    <p className="mt-1 flex items-start gap-1.5 pl-12 text-small text-bad">
                      <Icon name="error" size={16} className="mt-px shrink-0" />
                      {j.error}
                    </p>
                  ) : (
                    <Progress value={pct} tone="action" label={`${j.file.name} progress`} className="mt-2 ml-12 max-w-[calc(100%-48px)]" />
                  )}
                </div>
                {j.phase === "error" ? (
                  <span className="flex shrink-0 gap-1">
                    <Button type="button" size="sm" icon="refresh" onClick={() => retry(j)}>
                      Retry
                    </Button>
                    <IconButton icon="close" label={`Dismiss ${j.file.name}`} dense variant="ghost" onClick={() => setJobs((all) => all.filter((x) => x.id !== j.id))} />
                  </span>
                ) : (
                  <IconButton icon="close" label={`Cancel ${j.file.name}`} dense variant="ghost" onClick={() => j.ctrl.abort()} />
                )}
              </li>
            );
          })}
          {working > 0 && <li className="sr-only" role="status">{`Adding ${plural(working, "file", "files")} to ${vault.name}`}</li>}
        </ul>
      )}

      {!files && !error && <VaultFilesSkeleton label="Decrypting file names" />}

      {files && files.length === 0 && jobs.length === 0 && (
        <EmptyState
          pose="guarding"
          drawKey="vault-files"
          title={`Nothing in ${vault.name} yet`}
          description="Add files and they’re encrypted before they leave this device."
          actions={
            <Button type="button" size="sm" icon="plus" className="max-md:hidden" onClick={() => input.current?.click()}>
              Choose files
            </Button>
          }
        />
      )}

      {files && files.length > 0 && (
        <Table label={`Files in ${vault.name}`}>
          <TableHeader columns={COLUMNS} phoneColumns={PHONE_COLUMNS} className="tracking-[0.06em] uppercase">
            <TableHead>Name</TableHead>
            <TableHead hideOnPhone>Size</TableHead>
            <TableHead hideOnPhone>Added</TableHead>
            <TableHead align="end">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableHeader>
          {files.map((f) => (
            <TableRow
              key={f.id}
              columns={COLUMNS}
              phoneColumns={PHONE_COLUMNS}
              interactive={!f.unreadable}
              className="relative"
            >
              <TableCell>
                <span className="flex min-w-0 items-center gap-2">
                  {f.unreadable ? (
                    <FileName name={f.name} sub={<span className="md:hidden">{`${formatBytes(f.size)} · ${formatShortDate(f.createdAt)}`}</span>} className="min-w-0" />
                  ) : (
                    // Its ::before covers the row, so a click anywhere on the row opens the file.
                    <button
                      type="button"
                      aria-label={`Open ${f.name}`}
                      onClick={() => void openPreview(f)}
                      className="flex min-w-0 rounded-sm border-0 bg-transparent p-0 text-left text-ink before:absolute before:inset-0"
                    >
                      <FileName name={f.name} sub={<span className="md:hidden">{`${formatBytes(f.size)} · ${formatShortDate(f.createdAt)}`}</span>} className="min-w-0" />
                    </button>
                  )}
                  {f.unreadable && <Badge tone="bad">Can’t decrypt</Badge>}
                </span>
              </TableCell>
              <TableCell hideOnPhone muted>
                {formatBytes(f.size)}
              </TableCell>
              <TableCell hideOnPhone muted>
                <span title={formatWhen(f.createdAt, { relative: false })}>{formatShortDate(f.createdAt)}</span>
              </TableCell>
              <TableCell align="end" className="relative items-center gap-1">
                {!f.unreadable && <IconButton icon="download" label={`Download ${f.name}`} dense variant="ghost" className="max-md:hidden" onClick={() => void download(f)} />}
                <Menu
                  align="end"
                  trigger={<IconButton icon="more" label={`More for ${f.name}`} dense variant="ghost" />}
                  items={[
                    ...(f.unreadable
                      ? []
                      : [
                          { label: "Open", icon: "eye" as const, onSelect: () => void openPreview(f) },
                          { label: "Download", icon: "download" as const, onSelect: () => void download(f) },
                          { label: "Rename", icon: "rename" as const, onSelect: () => startRename(f) },
                          "separator" as const,
                        ]),
                    { label: "Remove from vault…", icon: "trash", danger: true, onSelect: () => setRemove(f) },
                  ]}
                />
              </TableCell>
            </TableRow>
          ))}
        </Table>
      )}

      <Fab icon="plus" label="Add files" onClick={() => input.current?.click()} />

      <Sheet
        open={!!preview}
        onOpenChange={(o) => {
          if (!o) {
            previewCtrl.current?.abort();
            setPreview(null);
          }
        }}
        title={preview?.file.name ?? ""}
        description={preview ? `${formatBytes(preview.file.size)} · added ${formatWhen(preview.file.createdAt, { style: "sentence" })}` : undefined}
        footer={
          preview && (
            <Button type="button" variant="primary" icon="download" block disabled={!preview.blob} onClick={() => preview.blob && saveBlob(preview.blob, preview.file.name)}>
              Download
            </Button>
          )
        }
      >
        {preview && <PreviewBody preview={preview} onRetry={() => void openPreview(preview.file)} />}
      </Sheet>

      <ConfirmDialog
        open={!!remove}
        onOpenChange={(o) => !o && setRemove(null)}
        title={remove ? `Remove ${remove.name}?` : ""}
        description="Drey deletes the encrypted file and its older versions from your storage. It can’t be restored."
        confirmLabel="Remove for good"
        tone="danger"
        onConfirm={async () => {
          if (remove) await removeFile(remove);
        }}
      />
    </div>
  );
}

function PreviewBody({ preview, onRetry }: { preview: Preview; onRetry: () => void }) {
  const { file, url, blob, done, error, text } = preview;
  if (error) {
    return (
      <Banner
        tone="bad"
        action={
          <Button type="button" size="sm" icon="refresh" onClick={onRetry}>
            Try again
          </Button>
        }
      >
        {error}
      </Banner>
    );
  }
  if (!blob) {
    const pct = file.size ? Math.round((done / file.size) * 100) : 0;
    return (
      <div role="status" className="flex flex-col items-center gap-3 py-10 text-center">
        <Spinner size={20} label="Decrypting" />
        <p className="text-small text-muted">Decrypting on this device · {pct}%</p>
        <Progress value={pct} label="Decrypting progress" className="w-full max-w-[280px]" />
      </div>
    );
  }
  const kind = previewKind(file);
  if (kind === "image" && url) return <img src={url} alt={file.name} className="mx-auto max-h-[70dvh] w-auto max-w-full rounded-md object-contain" />;
  if (kind === "video" && url) return <video src={url} controls playsInline className="w-full rounded-md bg-ink" />;
  if (kind === "audio" && url) return <audio src={url} controls className="w-full" />;
  if (kind === "pdf" && url) return <iframe src={url} title={file.name} className="h-[70dvh] w-full rounded-md border border-line bg-surface" />;
  if (kind === "text" && text !== undefined)
    return <pre className="max-h-[70dvh] overflow-auto rounded-md border border-line bg-sunken p-4 font-mono text-small whitespace-pre-wrap text-ink">{text}</pre>;
  return (
    <div className="flex flex-col items-center gap-3 py-10 text-center">
      <FileName name={file.name} sub={formatBytes(file.size)} />
      <p className="max-w-[320px] text-small text-muted">Drey can’t show this kind of file here. Download it to open it on this device.</p>
    </div>
  );
}
