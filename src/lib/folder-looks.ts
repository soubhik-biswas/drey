import { getDb, now, tx } from "./db";
import { badRequest } from "./errors";
import { rangeEnd } from "./indexer";
import { parentOf } from "./paths";

export const FOLDER_COLORS = ["files", "photos", "sharing", "protect", "manage"] as const;
export type FolderColor = (typeof FOLDER_COLORS)[number];
export type FolderLook = { color?: FolderColor; emoji?: string };

type Row = { prefix: string; color: FolderColor | null; emoji: string | null };

// A string, because this flag is newer than the language level the project compiles to.
const ONE_EMOJI = new RegExp("^\\p{RGI_Emoji}$", "v");
const AS_PICTURE = "\u{FE0F}";

function cleanColor(raw: unknown): FolderColor | null {
  if (raw === undefined || raw === null || raw === "") return null;
  if (!FOLDER_COLORS.includes(raw as FolderColor)) throw badRequest("Pick one of the five folder colours.");
  return raw as FolderColor;
}

function cleanEmoji(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const text = typeof raw === "string" ? raw.trim() : "";
  if (text.length > 0 && text.length <= 32) {
    if (ONE_EMOJI.test(text)) return text;
    // Some keyboards send a heart or a sun without the mark that makes it draw as a picture.
    if (ONE_EMOJI.test(text + AS_PICTURE)) return text + AS_PICTURE;
  }
  throw badRequest("Pick a single emoji.");
}

const lookOf = (r: Pick<Row, "color" | "emoji">): FolderLook => ({ ...(r.color ? { color: r.color } : {}), ...(r.emoji ? { emoji: r.emoji } : {}) });

export function looksIn(bucketId: number, parent: string): Map<string, FolderLook> {
  const rows = getDb().prepare("select prefix, color, emoji from folder_looks where bucket_id = ? and parent = ?").all(bucketId, parent) as Row[];
  return new Map(rows.map((r) => [r.prefix, lookOf(r)]));
}

export function setFolderLook(bucketId: number, prefix: string, input: { color: unknown; emoji: unknown }): FolderLook {
  const color = cleanColor(input.color);
  const emoji = cleanEmoji(input.emoji);
  const d = getDb();
  if (!color && !emoji) {
    d.prepare("delete from folder_looks where bucket_id = ? and prefix = ?").run(bucketId, prefix);
    return {};
  }
  d.prepare(
    `insert into folder_looks (bucket_id, prefix, parent, color, emoji, updated_at) values (?, ?, ?, ?, ?, ?)
     on conflict(bucket_id, prefix) do update set color = excluded.color, emoji = excluded.emoji, updated_at = excluded.updated_at`,
  ).run(bucketId, prefix, parentOf(prefix), color, emoji, now());
  return lookOf({ color, emoji });
}

export function moveFolderLooks(bucketId: number, from: string, to: string): void {
  const d = getDb();
  const rows = d.prepare("select prefix from folder_looks where bucket_id = ? and prefix >= ? and prefix < ?").all(bucketId, from, rangeEnd(from)) as { prefix: string }[];
  const update = d.prepare("update folder_looks set prefix = ?, parent = ? where bucket_id = ? and prefix = ?");
  tx(() => {
    // Anything left at the new place belonged to a folder that is no longer there.
    d.prepare("delete from folder_looks where bucket_id = ? and prefix >= ? and prefix < ?").run(bucketId, to, rangeEnd(to));
    for (const r of rows) {
      const next = to + r.prefix.slice(from.length);
      update.run(next, parentOf(next), bucketId, r.prefix);
    }
  });
}

export function dropFolderLooks(bucketId: number, prefix: string): void {
  getDb().prepare("delete from folder_looks where bucket_id = ? and prefix >= ? and prefix < ?").run(bucketId, prefix, rangeEnd(prefix));
}
