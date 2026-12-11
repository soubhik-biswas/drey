import { ClashError, type Source, type Stat } from "./runner";
import type { Place } from "./types";

// The subset of the File System Access API this code needs, so a real folder and the in-memory demo folder share one path.
export interface WritableLike {
  write(data: Blob): Promise<void>;
  close(): Promise<void>;
  abort(reason?: unknown): Promise<void>;
}

export interface FileLike {
  readonly kind: "file";
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(opts?: { keepExistingData?: boolean }): Promise<WritableLike>;
  move?(dir: DirLike, name: string): Promise<void>;
}

export interface DirLike {
  readonly kind: "directory";
  readonly name: string;
  getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<DirLike>;
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<FileLike>;
  removeEntry(name: string, opts?: { recursive?: boolean }): Promise<void>;
  entries(): AsyncIterable<[string, DirLike | FileLike]>;
  queryPermission?(opts: { mode: "read" | "readwrite" }): Promise<PermissionState>;
  requestPermission?(opts: { mode: "read" | "readwrite" }): Promise<PermissionState>;
}

const nameOf = (e: unknown) => (e && typeof e === "object" && "name" in e ? String((e as { name: unknown }).name) : "");

export async function canWrite(dir: DirLike, ask: boolean): Promise<boolean> {
  if (!dir.queryPermission) return true;
  if ((await dir.queryPermission({ mode: "readwrite" })) === "granted") return true;
  if (!ask || !dir.requestPermission) return false;
  return (await dir.requestPermission({ mode: "readwrite" })) === "granted";
}

export function localSource(root: DirLike, label = root.name): Source {
  const dirs = new Map<string, Promise<DirLike>>();

  const openDir = (dir: string[]): Promise<DirLike> => {
    if (!dir.length) return Promise.resolve(root);
    const key = dir.join("/");
    let p = dirs.get(key);
    if (!p) {
      p = openDir(dir.slice(0, -1)).then((parent) => parent.getDirectoryHandle(dir[dir.length - 1]));
      p.catch(() => dirs.delete(key));
      dirs.set(key, p);
    }
    return p;
  };

  async function stat(at: Place): Promise<Stat> {
    let parent: DirLike;
    try {
      parent = await openDir(at.dir);
    } catch (e) {
      if (["NotFoundError", "TypeMismatchError"].includes(nameOf(e))) return null;
      throw e;
    }
    try {
      const f = await parent.getFileHandle(at.name);
      return { kind: "file", size: (await f.getFile()).size };
    } catch (e) {
      if (nameOf(e) === "NotFoundError") return null;
      if (nameOf(e) === "TypeMismatchError") return { kind: "dir" };
      throw e;
    }
  }

  async function writeCopy(file: File, dir: DirLike, name: string) {
    const h = await dir.getFileHandle(name, { create: true });
    const w = await h.createWritable({ keepExistingData: false });
    try {
      await w.write(file);
      await w.close();
    } catch (e) {
      await w.abort().catch(() => {});
      await dir.removeEntry(name).catch(() => {});
      throw e;
    }
    const written = await (await dir.getFileHandle(name)).getFile();
    if (written.size !== file.size) {
      await dir.removeEntry(name).catch(() => {});
      throw new Error("The copy came out a different size, so it was removed and the original kept");
    }
  }

  async function guardFree(to: Place) {
    if ((await stat(to)) !== null) throw new ClashError(to.name);
  }

  return {
    kind: "local",
    label,
    canTag: false,
    stat,
    async makeDir(dir) {
      const made: string[][] = [];
      let parent = root;
      for (let i = 0; i < dir.length; i++) {
        const key = dir.slice(0, i + 1).join("/");
        const cached = dirs.get(key);
        if (cached) {
          parent = await cached;
          continue;
        }
        let next: DirLike;
        try {
          next = await parent.getDirectoryHandle(dir[i]);
        } catch (e) {
          if (nameOf(e) === "TypeMismatchError") throw new Error(`A file named “${dir[i]}” is where a folder needs to go`);
          if (nameOf(e) !== "NotFoundError") throw e;
          next = await parent.getDirectoryHandle(dir[i], { create: true });
          made.push(dir.slice(0, i + 1));
        }
        dirs.set(key, Promise.resolve(next));
        parent = next;
      }
      return made;
    },
    async move(from, to) {
      await guardFree(to);
      const fromDir = await openDir(from.dir);
      const toDir = await openDir(to.dir);
      const handle = await fromDir.getFileHandle(from.name);
      const size = (await handle.getFile()).size;
      if (typeof handle.move === "function") {
        try {
          await handle.move(toDir, to.name);
          return;
        } catch (e) {
          if (["NotAllowedError", "SecurityError"].includes(nameOf(e))) throw e;
          const [src, dst] = await Promise.all([stat(from), stat(to)]);
          if (!src && dst?.kind === "file" && dst.size === size) return;
          if (!src || dst) throw e;
        }
      }
      await writeCopy(await handle.getFile(), toDir, to.name);
      await fromDir.removeEntry(from.name);
    },
    async copy(from, to) {
      await guardFree(to);
      const file = await (await (await openDir(from.dir)).getFileHandle(from.name)).getFile();
      await writeCopy(file, await openDir(to.dir), to.name);
    },
    async removeOurs(at, expectedSize) {
      const now = await stat(at);
      if (now?.kind !== "file" || now.size !== expectedSize) throw new Error("It changed since it was made, so it was kept");
      await (await openDir(at.dir)).removeEntry(at.name);
    },
    async removeIfEmpty(dir) {
      if (!dir.length) return false;
      const handle = await openDir(dir).catch(() => null);
      if (!handle) return false;
      for await (const _ of handle.entries()) return false;
      await (await openDir(dir.slice(0, -1))).removeEntry(dir[dir.length - 1]);
      dirs.delete(dir.join("/"));
      return true;
    },
  };
}
