import { now } from "./db";
import { HttpError } from "./errors";

export const KEY_FETCH_WINDOW_MS = 10 * 60_000;
export type KeyFetch = "locks" | "files";

const DEFAULTS: Record<KeyFetch, number> = { locks: 30, files: 600 };
const ENV: Record<KeyFetch, string> = { locks: "DREY_VAULT_LOCK_FETCHES", files: "DREY_VAULT_FILE_FETCHES" };

const g = globalThis as typeof globalThis & { __dreyVaultFetches?: Map<string, number[]> };
const hits: Map<string, number[]> = (g.__dreyVaultFetches ??= new Map<string, number[]>());

export function keyFetchLimit(kind: KeyFetch): number {
  const n = Number(process.env[ENV[kind]]);
  return Number.isInteger(n) && n > 0 ? n : DEFAULTS[kind];
}

// Wrapped keys are useless without the passphrase, but a stolen session shouldn't get to pull them in bulk.
export function throttleKeyFetch(vault: { id: number; created_at: number }, kind: KeyFetch, at = now()) {
  const slot = `${vault.id}:${vault.created_at}:${kind}`;
  const since = at - KEY_FETCH_WINDOW_MS;
  const list = (hits.get(slot) ?? []).filter((t) => t > since);
  const limit = keyFetchLimit(kind);
  if (list.length >= limit) {
    hits.set(slot, list);
    const retryAfter = Math.max(1, Math.ceil((list[0] + KEY_FETCH_WINDOW_MS - at) / 1000));
    const minutes = Math.ceil(retryAfter / 60);
    throw new HttpError(429, `This vault was opened too many times in a short while. Wait ${minutes} ${minutes === 1 ? "minute" : "minutes"} and try again.`, "vault_throttled", {
      retryAfter,
    });
  }
  list.push(at);
  hits.set(slot, list);
}
