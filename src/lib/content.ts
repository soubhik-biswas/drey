import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { unzipSync } from "fflate";
import { getDb } from "./db";
import { s3, type BucketRow } from "./s3";
import type { ObjectRow } from "./indexer";
import { ARCHIVED } from "./files";
import { hasTool, run } from "./tools";
import { extOf } from "./paths";
import { getSettings, type SearchType } from "./settings";

const MB = 1024 ** 2;

export function searchTypeOf(o: Pick<ObjectRow, "kind" | "name">): SearchType | null {
  const ext = extOf(o.name);
  if (ext === "pdf") return "pdf";
  if (["docx", "pptx"].includes(ext)) return "docx";
  if (["odt", "odp"].includes(ext)) return "odf";
  if (["xlsx", "ods"].includes(ext)) return "sheets";
  if (o.kind === "text") return "text";
  if (["jpg", "jpeg", "png", "tif", "tiff", "webp"].includes(ext)) return "ocr";
  return null;
}

const LIMITS: Record<SearchType, number> = { pdf: 50 * MB, docx: 50 * MB, odf: 50 * MB, sheets: 30 * MB, text: 5 * MB, ocr: 20 * MB };

export function contentCandidates(limit: number): ObjectRow[] {
  const s = getSettings().addons;
  if (!s.search || s.searchPaused) return [];
  const rows = getDb()
    .prepare(
      `select * from objects where content_state is null and kind in ('text', 'pdf', 'document', 'image')
       and storage_class not in ('GLACIER', 'DEEP_ARCHIVE') order by last_modified desc limit ?`,
    )
    .all(limit * 10) as ObjectRow[];
  const out: ObjectRow[] = [];
  for (const o of rows) {
    const t = searchTypeOf(o);
    const wanted = t && s.searchTypes.includes(t) && (!s.searchBuckets || s.searchBuckets.includes(o.bucket_id)) && (t !== "ocr" || hasTool("tesseract"));
    if (!wanted) {
      setState(o, t ? "off" : "skip");
      continue;
    }
    out.push(o);
    if (out.length >= limit) break;
  }
  return out;
}

function setState(o: Pick<ObjectRow, "bucket_id" | "key">, state: string) {
  getDb().prepare("update objects set content_state = ? where bucket_id = ? and key = ?").run(state, o.bucket_id, o.key);
}

function xmlText(xml: string): string {
  return xml
    .replace(/<\/(w:p|a:p|text:p|text:h|row|si)>/g, "\n")
    .replace(/<(w:tab|text:tab)\/>/g, "\t")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n");
}

export function officePages(bytes: Uint8Array, ext: string): string[] {
  const files = unzipSync(bytes, {
    filter: (f) =>
      f.name === "content.xml" ||
      f.name === "word/document.xml" ||
      /^word\/(header|footer|footnotes)\d*\.xml$/.test(f.name) ||
      /^ppt\/slides\/slide\d+\.xml$/.test(f.name) ||
      f.name === "xl/sharedStrings.xml" ||
      /^xl\/worksheets\/sheet\d+\.xml$/.test(f.name),
  });
  const dec = new TextDecoder();
  if (ext === "pptx") {
    return Object.keys(files)
      .filter((n) => n.startsWith("ppt/slides/"))
      .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)![1]) - Number(/(\d+)\.xml$/.exec(b)![1]))
      .map((n) => xmlText(dec.decode(files[n])));
  }
  return [Object.values(files).map((f) => xmlText(dec.decode(f))).join("\n")];
}

async function withTemp<T>(bytes: Uint8Array, ext: string, fn: (file: string) => Promise<T>): Promise<T> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "drey-txt-"));
  try {
    const file = path.join(tmp, `in.${ext}`);
    fs.writeFileSync(file, bytes);
    return await fn(file);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

export async function extractContent(bucket: BucketRow, o: ObjectRow) {
  const type = searchTypeOf(o);
  if (!type || ARCHIVED.has(o.storage_class ?? "") || o.size > LIMITS[type]) return setState(o, "skip");
  if (type === "pdf" && !hasTool("pdftotext")) return setState(o, "skip");
  try {
    const r = await s3(bucket).send(new GetObjectCommand({ Bucket: bucket.name, Key: o.key }));
    const bytes: Uint8Array = await r.Body.transformToByteArray();
    let pages: string[];
    if (type === "pdf") {
      const text = await withTemp(bytes, "pdf", async (f) => (await run("pdftotext", ["-q", "-enc", "UTF-8", f, "-"], { timeoutMs: 60_000, maxBytes: 8 * MB })).toString("utf8"));
      pages = text.split("\f");
    } else if (type === "ocr") {
      pages = [await withTemp(bytes, extOf(o.name), async (f) => (await run("tesseract", [f, "stdout"], { timeoutMs: 120_000, maxBytes: MB })).toString("utf8"))];
    } else if (type === "text") {
      if (Buffer.from(bytes.subarray(0, 8000)).includes(0)) return setState(o, "skip");
      pages = [new TextDecoder().decode(bytes)];
    } else {
      pages = officePages(bytes, extOf(o.name));
    }
    const d = getDb();
    d.prepare("delete from content_fts where bucket_id = ? and key = ?").run(o.bucket_id, o.key);
    const ins = d.prepare("insert into content_fts (bucket_id, key, page, body) values (?, ?, ?, ?)");
    let budget = 2_000_000;
    pages.forEach((p, i) => {
      if (!p.trim() || budget <= 0) return;
      ins.run(o.bucket_id, o.key, pages.length > 1 ? i + 1 : null, p.slice(0, budget));
      budget -= p.length;
    });
    setState(o, "ok");
  } catch {
    setState(o, "fail");
  }
}

export function contentStats() {
  const r = getDb()
    .prepare("select sum(content_state = 'ok') as indexed, sum(content_state is null and kind in ('text','pdf','document')) as pending, sum(content_state = 'fail') as failed from objects")
    .get() as { indexed: number | null; pending: number | null; failed: number | null };
  const failedExamples = getDb().prepare("select key from objects where content_state = 'fail' limit 20").all() as { key: string }[];
  return {
    indexed: r.indexed ?? 0,
    pending: r.pending ?? 0,
    failed: r.failed ?? 0,
    failedExamples: failedExamples.map((f) => f.key),
    pdf: hasTool("pdftotext"),
    ocr: hasTool("tesseract"),
  };
}

export function clearContentIndex() {
  getDb().exec("delete from content_fts; update objects set content_state = null;");
}

export function reconsiderSkipped() {
  getDb().exec("update objects set content_state = null where content_state = 'off'");
}
