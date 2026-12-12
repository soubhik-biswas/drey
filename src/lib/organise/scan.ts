import { extOf, kindOf, looksLikeScreenshot } from "./facts";
import type { DirLike, FileLike } from "./local-source";
import type { FileFacts } from "./types";

const JUNK = /^(thumbs\.db|desktop\.ini|icon\r)$/i;
// Bundles look like folders but are one thing to the person (apps, photo libraries, projects); never reach inside them.
const PACKAGE = /\.(app|photoslibrary|fcpbundle|imovielibrary|logicx|band|bundle|framework|plugin|kext|xcodeproj|xcworkspace|rtfd|lrdata|key|pages|numbers|sketch|dtbase2)$/i;
const SKIP_DIRS = /^(node_modules|__pycache__|\$recycle\.bin|system volume information)$/i;

export type ScanResult = {
  files: FileFacts[];
  dirs: string[][];
  skipped: number;
  unreadable: number;
  truncated: boolean;
};

// listed: files found so far; read: how many of them have their size, type and date.
export type ScanProgress = { listed: number; read: number; photos: number; videos: number };

export type ScanOptions = {
  recursive: boolean;
  limit?: number;
  onProgress?: (p: ScanProgress) => void;
  stop?: () => boolean;
};

export const SCAN_LIMIT = 200_000;

export async function scanFolder(root: DirLike, opts: ScanOptions): Promise<ScanResult> {
  const files: FileFacts[] = [];
  const dirs: string[][] = [];
  const limit = opts.limit ?? SCAN_LIMIT;
  let skipped = 0;
  let unreadable = 0;
  let truncated = false;
  let sinceYield = 0;
  let photos = 0;
  let videos = 0;
  const report = () => opts.onProgress?.({ listed: pending.length, read: files.length + unreadable, photos, videos });

  const pending: { handle: FileLike; dir: string[] }[] = [];
  const walk = async (dir: DirLike, path: string[]) => {
    for await (const [name, entry] of dir.entries()) {
      if (opts.stop?.()) return;
      if (pending.length >= limit) {
        truncated = true;
        return;
      }
      if (name.startsWith(".") || JUNK.test(name)) {
        skipped++;
        continue;
      }
      if (entry.kind === "directory") {
        if (PACKAGE.test(name) || SKIP_DIRS.test(name)) {
          skipped++;
          continue;
        }
        dirs.push([...path, name]);
        if (opts.recursive) await walk(entry, [...path, name]);
        continue;
      }
      pending.push({ handle: entry, dir: path });
      if (++sinceYield >= 250) {
        sinceYield = 0;
        report();
        await new Promise((r) => setTimeout(r, 0));
      }
    }
  };
  await walk(root, []);

  let i = 0;
  const worker = async () => {
    while (i < pending.length && !opts.stop?.()) {
      const { handle, dir } = pending[i++];
      try {
        const file = await handle.getFile();
        const id = [...dir, handle.name].join("/");
        const f: FileFacts = { id, dir, name: handle.name, ext: extOf(handle.name), kind: kindOf(handle.name, file.type), size: file.size, modified: file.lastModified };
        f.screenshot = looksLikeScreenshot(f);
        files.push(f);
        if (f.kind === "image" || f.kind === "raw") photos++;
        else if (f.kind === "video") videos++;
      } catch {
        unreadable++;
      }
      if ((files.length + unreadable) % 50 === 0) report();
    }
  };
  await Promise.all(Array.from({ length: 16 }, worker));
  files.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  report();
  return { files, dirs, skipped, unreadable, truncated };
}
