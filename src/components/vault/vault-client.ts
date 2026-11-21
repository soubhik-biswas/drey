"use client";

import { api } from "@/client/api";
import { decryptFile, encryptSelfDescribing, openMeta, sealMeta, type FileMeta, type RecoveryLock, type VaultLocks } from "@/client/vault-crypto";

export type VaultSummary = {
  id: number;
  name: string;
  storage: { id: number; name: string } | null;
  files: number;
  bytes: number;
  createdAt: number;
  updatedAt: number;
  recoveryMadeAt: number;
  recoverySavedAt: number | null;
};

export type VaultDetail = VaultSummary & { locks: VaultLocks; dreyName: string };

export type SealedFile = {
  id: string;
  meta: string;
  wrappedKey: string;
  chunkSize: number;
  size: number;
  cipherSize: number;
  createdAt: number;
  format?: number;
  headerSize?: number;
  renamedAt?: number | null;
  kitMadeAt?: number;
};
export type OpenFile = SealedFile & FileMeta & { unreadable?: boolean };

type Start =
  | { mode: "single"; url: string; headers: Record<string, string> }
  | { mode: "multipart"; partSize: number; partCount: number };

export const MAX_VAULT_FILE = 2 * 1024 ** 3;

export async function openFiles(key: CryptoKey, files: SealedFile[]): Promise<OpenFile[]> {
  return Promise.all(
    files.map(async (f) => {
      try {
        return { ...f, ...(await openMeta(key, f.meta)) };
      } catch {
        return { ...f, name: "Unreadable file", type: "", unreadable: true };
      }
    }),
  );
}

function put(url: string, body: Blob, headers: Record<string, string>, onProgress: (n: number) => void, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    signal.addEventListener("abort", abort, { once: true });
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      signal.removeEventListener("abort", abort);
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.getResponseHeader("ETag") ?? "");
      else reject(new Error(`Your storage refused the upload (${xhr.status}).`));
    };
    xhr.onerror = () => {
      signal.removeEventListener("abort", abort);
      reject(new Error("Couldn't reach your storage. Check the connection and try again."));
    };
    xhr.onabort = () => reject(new DOMException("Cancelled", "AbortError"));
    xhr.send(body);
  });
}

export type Phase = { phase: "encrypting" | "uploading"; done: number; total: number };

export async function addToVault(
  vaultId: number,
  key: CryptoKey,
  recovery: RecoveryLock,
  file: File,
  onPhase: (p: Phase) => void,
  signal: AbortSignal,
): Promise<SealedFile> {
  if (file.size > MAX_VAULT_FILE) throw new Error("Vault files can be up to 2 GB each.");
  onPhase({ phase: "encrypting", done: 0, total: file.size });
  const meta = await sealMeta(key, { name: file.name, type: file.type });
  const enc = await encryptSelfDescribing(key, file, { recovery, meta, signal, onProgress: (done) => onPhase({ phase: "encrypting", done, total: file.size }) });
  const r = await api<{ file: SealedFile; upload: Start }>(`/vaults/${vaultId}/files`, {
    body: { meta, wrappedKey: enc.wrappedKey, chunkSize: enc.chunkSize, size: file.size, format: enc.format, headerSize: enc.headerSize },
  });
  return uploadSealed(`/vaults/${vaultId}/files/${r.file.id}`, r.upload, enc.body, (done, total) => onPhase({ phase: "uploading", done, total }), signal);
}

// `base` is the file's add or upgrade route; both take /sign, /complete and /abort the same way.
async function uploadSealed(base: string, upload: Start, body: Blob, onProgress: (done: number, total: number) => void, signal: AbortSignal): Promise<SealedFile> {
  const total = body.size;
  try {
    onProgress(0, total);
    if (upload.mode === "single") {
      await put(upload.url, body, upload.headers, (n) => onProgress(n, total), signal);
      return (await api<{ file: SealedFile }>(`${base}/complete`, { body: {} })).file;
    }
    const { partSize, partCount } = upload;
    const loaded = new Map<number, number>();
    const parts: { PartNumber: number; ETag: string }[] = [];
    for (let first = 1; first <= partCount; first += 4) {
      const numbers = Array.from({ length: Math.min(4, partCount - first + 1) }, (_, i) => first + i);
      const { urls } = await api<{ urls: Record<number, string> }>(`${base}/sign`, { body: { parts: numbers } });
      await Promise.all(
        numbers.map(async (n) => {
          const slice = body.slice((n - 1) * partSize, Math.min(total, n * partSize));
          const etag = await put(
            urls[n],
            slice,
            {},
            (b) => {
              loaded.set(n, b);
              onProgress([...loaded.values()].reduce((a, c) => a + c, 0), total);
            },
            signal,
          );
          parts.push({ PartNumber: n, ETag: etag });
        }),
      );
    }
    return (await api<{ file: SealedFile }>(`${base}/complete`, { body: { parts } })).file;
  } catch (err) {
    await api(`${base}/abort`, { body: {} }).catch(() => {});
    throw err;
  }
}

export type UpgradePhase = { phase: "reading" | "encrypting" | "uploading" | "updating"; done: number; total: number };

export const needsUpgrade = (f: SealedFile, recoveryMadeAt: number) => (f.format ?? 1) < 2 || (f.kitMadeAt ?? 0) < recoveryMadeAt;

// Old-format files are re-encrypted on this device; newer ones only need the new kit's lock, which Drey writes in storage.
export async function upgradeInVault(vaultId: number, key: CryptoKey, recovery: RecoveryLock, file: OpenFile, onPhase: (p: UpgradePhase) => void, signal: AbortSignal): Promise<SealedFile> {
  if ((file.format ?? 1) >= 2) {
    onPhase({ phase: "updating", done: 0, total: 1 });
    return (await api<{ file: SealedFile }>(`/vaults/${vaultId}/files/${file.id}/restamp`, { body: {} })).file;
  }
  onPhase({ phase: "reading", done: 0, total: file.size });
  const plain = await readFromVault(vaultId, key, file, (done) => onPhase({ phase: "reading", done, total: file.size }), signal);
  onPhase({ phase: "encrypting", done: 0, total: file.size });
  const enc = await encryptSelfDescribing(key, plain, { recovery, meta: file.meta, signal, onProgress: (done) => onPhase({ phase: "encrypting", done, total: file.size }) });
  const r = await api<{ upload: Start }>(`/vaults/${vaultId}/files/${file.id}/upgrade`, {
    body: { wrappedKey: enc.wrappedKey, chunkSize: enc.chunkSize, headerSize: enc.headerSize, format: enc.format },
  });
  if (signal.aborted) {
    await api(`/vaults/${vaultId}/files/${file.id}/upgrade/abort`, { body: {} }).catch(() => {});
    throw new DOMException("Cancelled", "AbortError");
  }
  return uploadSealed(`/vaults/${vaultId}/files/${file.id}/upgrade`, r.upload, enc.body, (done, total) => onPhase({ phase: "uploading", done, total }), signal);
}

export async function readFromVault(vaultId: number, key: CryptoKey, file: OpenFile, onProgress: (done: number) => void, signal?: AbortSignal): Promise<Blob> {
  const { url } = await api<{ url: string }>(`/vaults/${vaultId}/files/${file.id}/url`);
  let res: Response;
  try {
    res = await fetch(url, { signal, credentials: "omit" });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new Error("Couldn't reach your storage. Check the connection and that browser access is set up for this storage.");
  }
  if (!res.ok || !res.body) throw new Error(`Your storage refused to send the file (${res.status}).`);
  return decryptFile(key, file, res.body, { type: file.type, onProgress });
}

export async function renameInVault(vaultId: number, key: CryptoKey, file: OpenFile, name: string): Promise<OpenFile> {
  const clean = name.trim().replace(/[\\/]/g, "-");
  if (!clean) throw new Error("Give the file a name.");
  const meta = await sealMeta(key, { name: clean, type: file.type });
  const r = await api<{ file: SealedFile }>(`/vaults/${vaultId}/files/${file.id}`, { method: "PATCH", body: { meta } });
  return { ...file, ...r.file, name: clean };
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
