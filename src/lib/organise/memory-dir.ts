import type { DirLike, FileLike, WritableLike } from "./local-source";

// An in-memory folder with the same behaviour as a File System Access directory: the demo runs on it and so do the tests.

type Fault = (op: "read" | "write" | "remove" | "move" | "mkdir", name: string) => Error | null;
type Options = { caseInsensitive?: boolean; nativeMove?: boolean; fault?: Fault };

const err = (name: string, msg: string) => new DOMException(msg, name);

class MemFile implements FileLike {
  readonly kind = "file" as const;
  constructor(
    public name: string,
    public data: Blob,
    public modified: number,
    public parent: MemDir,
  ) {}

  async getFile() {
    this.parent.check("read", this.name);
    return new File([this.data], this.name, { lastModified: this.modified });
  }

  async createWritable(): Promise<WritableLike> {
    const parts: Blob[] = [];
    let open = true;
    return {
      write: async (data: Blob) => {
        if (!open) throw err("InvalidStateError", "closed");
        this.parent.check("write", this.name);
        parts.push(data);
      },
      close: async () => {
        open = false;
        this.data = new Blob(parts);
        this.modified = Date.now();
      },
      abort: async () => {
        open = false;
      },
    };
  }

  get move(): FileLike["move"] {
    if (!this.parent.opts.nativeMove) return undefined;
    return async (dir: DirLike, name: string) => {
      this.parent.check("move", this.name);
      const target = dir as MemDir;
      if (target.find(name)) throw err("InvalidModificationError", "exists");
      this.parent.entriesMap.delete(this.parent.key(this.name));
      this.name = name;
      this.parent = target;
      target.entriesMap.set(target.key(name), this);
    };
  }
}

export class MemDir implements DirLike {
  readonly kind = "directory" as const;
  entriesMap = new Map<string, MemDir | MemFile>();
  constructor(
    public name: string,
    public opts: Options = {},
  ) {}

  key(name: string) {
    return this.opts.caseInsensitive ? name.toLowerCase() : name;
  }

  check(op: Parameters<Fault>[0], name: string) {
    const e = this.opts.fault?.(op, name);
    if (e) throw e;
  }

  find(name: string) {
    return this.entriesMap.get(this.key(name)) ?? null;
  }

  async getDirectoryHandle(name: string, o: { create?: boolean } = {}): Promise<MemDir> {
    const e = this.find(name);
    if (e instanceof MemDir) return e;
    if (e) throw err("TypeMismatchError", "is a file");
    if (!o.create) throw err("NotFoundError", "missing");
    this.check("mkdir", name);
    const d = new MemDir(name, this.opts);
    this.entriesMap.set(this.key(name), d);
    return d;
  }

  async getFileHandle(name: string, o: { create?: boolean } = {}): Promise<MemFile> {
    const e = this.find(name);
    if (e instanceof MemFile) return e;
    if (e) throw err("TypeMismatchError", "is a folder");
    if (!o.create) throw err("NotFoundError", "missing");
    this.check("write", name);
    const f = new MemFile(name, new Blob([]), Date.now(), this);
    this.entriesMap.set(this.key(name), f);
    return f;
  }

  async removeEntry(name: string, o: { recursive?: boolean } = {}) {
    const e = this.find(name);
    if (!e) throw err("NotFoundError", "missing");
    this.check("remove", name);
    if (e instanceof MemDir && e.entriesMap.size && !o.recursive) throw err("InvalidModificationError", "not empty");
    this.entriesMap.delete(this.key(name));
  }

  async *entries(): AsyncGenerator<[string, MemDir | MemFile]> {
    for (const e of [...this.entriesMap.values()]) yield [e.name, e];
  }

  add(path: string, data: Blob | string | number, modified = Date.UTC(2026, 0, 1)) {
    const parts = path.split("/");
    let dir: MemDir = this;
    for (const p of parts.slice(0, -1)) {
      let next = dir.find(p);
      if (!next) {
        next = new MemDir(p, this.opts);
        dir.entriesMap.set(dir.key(p), next);
      }
      if (!(next instanceof MemDir)) throw new Error(`${p} is a file`);
      dir = next;
    }
    const blob = data instanceof Blob ? data : typeof data === "number" ? new Blob([new Uint8Array(data)]) : new Blob([data]);
    const name = parts[parts.length - 1];
    dir.entriesMap.set(dir.key(name), new MemFile(name, blob, modified, dir));
    return this;
  }

  // Every file as "path → size", for comparing whole trees.
  snapshot(prefix = ""): Map<string, number> {
    const out = new Map<string, number>();
    for (const e of this.entriesMap.values()) {
      if (e instanceof MemFile) out.set(prefix + e.name, e.data.size);
      else {
        out.set(prefix + e.name + "/", -1);
        for (const [k, v] of e.snapshot(prefix + e.name + "/")) out.set(k, v);
      }
    }
    return out;
  }
}

export const memoryFolder = (name: string, opts: Options = {}) => new MemDir(name, opts);
