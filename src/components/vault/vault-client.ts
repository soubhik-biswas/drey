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
  const total = enc.body.size;
  try {
    onPhase({ phase: "uploading", done: 0, total });
    if (r.upload.mode === "single") {
      await put(r.upload.url, enc.body, r.upload.headers, (n) => onPhase({ phase: "uploading", done: n, total }), signal);
      return (await api<{ file: SealedFile }>(`/vaults/${vaultId}/files/${r.file.id}/complete`, { body: {} })).file;
    }
    const { partSize, partCount } = r.upload;
    const loaded = new Map<number, number>();
    const parts: { PartNumber: number; ETag: string }[] = [];
    for (let first = 1; first <= partCount; first += 4) {
      const numbers = Array.from({ length: Math.min(4, partCount - first + 1) }, (_, i) => first + i);
      const { urls } = await api<{ urls: Record<number, string> }>(`/vaults/${vaultId}/files/${r.file.id}/sign`, { body: { parts: numbers } });
      await Promise.all(
        numbers.map(async (n) => {
          const slice = enc.body.slice((n - 1) * partSize, Math.min(total, n * partSize));
          const etag = await put(
            urls[n],
            slice,
            {},
            (b) => {
              loaded.set(n, b);
              onPhase({ phase: "uploading", done: [...loaded.values()].reduce((a, c) => a + c, 0), total });
            },
            signal,
          );
          parts.push({ PartNumber: n, ETag: etag });
        }),
      );
    }
    return (await api<{ file: SealedFile }>(`/vaults/${vaultId}/files/${r.file.id}/complete`, { body: { parts } })).file;
  } catch (err) {
    await api(`/vaults/${vaultId}/files/${r.file.id}/abort`, { body: {} }).catch(() => {});
    throw err;
  }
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
