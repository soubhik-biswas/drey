"use client";

import type { IndexedFile } from "@/lib/organise-index";
import { LOOKALIKE_DISTANCE, bestFirst, groupSimilar, type Shot } from "@/lib/organise/vision";
import { api, ApiError } from "@/client/api";
import { extOf, kindOf, looksLikeScreenshot } from "@/lib/organise/facts";
import { ClashError, StopError, type Source, type Stat } from "@/lib/organise/runner";
import type { FileFacts, Place } from "@/lib/organise/types";

type Listed = {
  bucket: { id: number; name: string };
  prefix: string;
  files: IndexedFile[];
  folders: string[];
  truncated: boolean;
};

export type CloudScan = { files: FileFacts[]; dirs: string[][]; truncated: boolean; storage: string };

const segments = (rel: string) => rel.split("/").filter(Boolean);

// Drey keeps a photo's camera time as a wall clock; the rules read dates on this device's clock.
function localMoment(wall: number): number {
  const t = new Date(wall);
  return new Date(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), t.getUTCHours(), t.getUTCMinutes(), t.getUTCSeconds()).getTime();
}

export async function scanCloud(bucket: number, prefix: string, recursive: boolean): Promise<CloudScan> {
  const q = new URLSearchParams({ bucket: String(bucket), prefix, recursive: recursive ? "1" : "0" });
  const r = await api<Listed>(`/organise/facts?${q}`);
  const files: FileFacts[] = [];
  const byEtag = new Map<string, FileFacts>();
  const looks = new Map<string, string>();
  for (const o of r.files) {
    const rel = o.key.slice(prefix.length);
    const parts = segments(rel);
    const name = parts.pop()!;
    if (!name || name.startsWith(".") || parts.some((p) => p.startsWith("."))) continue;
    const f: FileFacts = { id: rel, dir: parts, name, ext: extOf(name), kind: kindOf(name), size: o.size, modified: o.modified };
    if (o.taken) f.taken = f.kind === "video" ? o.taken : localMoment(o.taken);
    if (o.camera) f.camera = o.camera;
    if (o.width && o.height) {
      f.width = o.width;
      f.height = o.height;
    }
    if (o.duration) f.duration = o.duration;
    f.hasLocation = o.located;
    f.screenshot = looksLikeScreenshot(f);
    if (o.blurry !== null) f.blurry = o.blurry;
    if (o.look) looks.set(f.id, o.look);
    // Same size and the same storage checksum: an exact copy. Flagged or moved only, never deleted.
    if (o.etag && o.size > 0) {
      const k = `${o.size}:${o.etag}`;
      const first = byEtag.get(k);
      if (first) f.duplicateOf = first.id;
      else byEtag.set(k, f);
    }
    files.push(f);
  }
  markLookalikes(files, looks);
  const dirs = r.folders.map((p) => segments(p.slice(prefix.length))).filter((d) => d.length && !d.some((p) => p.startsWith(".")));
  return { files, dirs, truncated: r.truncated, storage: r.bucket.name };
}

// Drey's stored look-alike hashes, grouped the same way as on this device: same moment, same shape, best shot kept.
function markLookalikes(files: FileFacts[], looks: Map<string, string>) {
  const shots: Shot[] = files.flatMap((f) => {
    const hash = looks.get(f.id);
    return hash && !f.duplicateOf && !f.screenshot ? [{ id: f.id, hash, brightness: 0, landscape: (f.width ?? 1) >= (f.height ?? 1), time: f.taken }] : [];
  });
  const byId = new Map(files.map((f) => [f.id, f]));
  for (const group of groupSimilar(shots, LOOKALIKE_DISTANCE)) {
    const ranked = group.map((id) => byId.get(id)!).sort(bestFirst);
    for (const f of ranked.slice(1)) f.similarOf = ranked[0].id;
  }
}

const fatalCodes = new Set([401, 403]);

function rethrow(e: unknown): never {
  if (e instanceof ApiError) {
    if (e.code === "exists" || e.status === 409) throw new ClashError(String(e.data?.name ?? "That name"));
    if (fatalCodes.has(e.status)) throw new StopError(e.message);
    if (e.code === "network") throw new StopError(e.message);
    throw new Error(e.message);
  }
  throw e;
}

export function dreySource(bucket: number, prefix: string, label: string): Source {
  const keyOf = (at: Place) => prefix + [...at.dir, at.name].join("/");
  const dirKey = (dir: string[]) => prefix + dir.map((d) => d + "/").join("");
  const tagIds = new Map<string, number>();

  async function tagId(name: string): Promise<number> {
    const known = tagIds.get(name.toLowerCase());
    if (known) return known;
    const r = await api<{ tags: { id: number; name: string; bucketId: number }[] }>(`/tags?bucket=${bucket}`);
    for (const t of r.tags) if (t.bucketId === bucket) tagIds.set(t.name.toLowerCase(), t.id);
    const found = tagIds.get(name.toLowerCase());
    if (found) return found;
    const made = await api<{ tag: { id: number } }>("/tags", { body: { bucket, name } }).catch(rethrow);
    tagIds.set(name.toLowerCase(), made.tag.id);
    return made.tag.id;
  }

  async function stat(at: Place): Promise<Stat> {
    const q = new URLSearchParams({ bucket: String(bucket), key: keyOf(at) });
    try {
      const r = await api<{ type: string; size?: number }>(`/object?${q}`);
      return r.type === "folder" ? { kind: "dir" } : { kind: "file", size: Number(r.size ?? 0) };
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null;
      return rethrow(e);
    }
  }

  return {
    kind: "drey",
    label,
    canTag: true,
    stat,
    async makeDir(dir) {
      const made: string[][] = [];
      for (let i = 1; i <= dir.length; i++) {
        const parent = dirKey(dir.slice(0, i - 1));
        try {
          await api("/folders", { body: { bucket, prefix: parent, name: dir[i - 1] } });
          made.push(dir.slice(0, i));
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 409)) rethrow(e);
          const here = await stat({ dir: dir.slice(0, i - 1), name: dir[i - 1] + "/" }).catch(() => null);
          if (here?.kind === "file") throw new Error(`A file named “${dir[i - 1]}” is where a folder needs to go`);
        }
      }
      return made;
    },
    async move(from, to) {
      const fromKey = keyOf(from);
      try {
        if (from.dir.join("/") === to.dir.join("/")) await api("/files/rename", { body: { bucket, key: fromKey, name: to.name } });
        else if (from.name === to.name) await api("/files/move", { body: { bucket, keys: [fromKey], dest: dirKey(to.dir) } });
        else {
          // The API moves under the same name, so a clash rename happens after the move, as a rename in place.
          if ((await stat({ dir: to.dir, name: from.name })) !== null) {
            const parked = { dir: from.dir, name: to.name };
            if ((await stat(parked)) !== null) throw new ClashError(to.name);
            await api("/files/rename", { body: { bucket, key: fromKey, name: to.name } });
            await api("/files/move", { body: { bucket, keys: [keyOf(parked)], dest: dirKey(to.dir) } });
          } else {
            await api("/files/move", { body: { bucket, keys: [fromKey], dest: dirKey(to.dir) } });
            await api("/files/rename", { body: { bucket, key: keyOf({ dir: to.dir, name: from.name }), name: to.name } });
          }
        }
      } catch (e) {
        rethrow(e);
      }
    },
    async copy(from, to) {
      try {
        const r = await api<{ to: string[] }>("/files/copy", { body: { bucket, keys: [keyOf(from)], dest: dirKey(to.dir) } });
        const made = r.to[0];
        // Storage names a clashing copy "name (copy).ext"; give it the name the plan chose.
        if (made && made !== keyOf(to)) await api("/files/rename", { body: { bucket, key: made, name: to.name } });
      } catch (e) {
        rethrow(e);
      }
    },
    async removeOurs(at, expectedSize) {
      const now = await stat(at);
      if (now?.kind !== "file" || now.size !== expectedSize) throw new Error("It changed since it was made, so it was kept");
      try {
        await api("/files/delete", { body: { bucket, keys: [keyOf(at)] } });
      } catch (e) {
        rethrow(e);
      }
    },
    async removeIfEmpty(dir) {
      const q = new URLSearchParams({ bucket: String(bucket), prefix: dirKey(dir) });
      try {
        const r = await api<{ folders: unknown[]; files: unknown[] }>(`/list?${q}`);
        if (r.folders.length || r.files.length) return false;
        await api("/files/delete", { body: { bucket, keys: [dirKey(dir)] } });
        return true;
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return false;
        return rethrow(e);
      }
    },
    async tag(at, name) {
      const id = await tagId(name);
      const key = keyOf(at);
      const before = await api<{ tags: number[] }>(`/tags/file?${new URLSearchParams({ bucket: String(bucket), key })}`).catch(() => ({ tags: [] as number[] }));
      if (before.tags.includes(id)) throw new Error(`It already had the tag “${name}”, so nothing changed`);
      await api("/tags/file", { body: { bucket, key, add: [id] } }).catch(rethrow);
    },
    async untag(at, name) {
      const id = await tagId(name);
      await api("/tags/file", { body: { bucket, key: keyOf(at), remove: [id] } }).catch(rethrow);
    },
  };
}
