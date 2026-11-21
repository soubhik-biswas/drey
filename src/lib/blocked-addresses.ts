import { getDb, now, tx } from "./db";
import { sha256 } from "./crypto";
import { badRequest, HttpError, notFound } from "./errors";
import { targetLabel } from "./shares";
import type { Principal } from "./access";

export const ipHash = (ip: string) => sha256(`drey-ip:${ip}`);

// Without a proxy header every visitor shows up as "local", so that hash can't single anyone out.
const UNKNOWN_HASH = ipHash("local");
const MAX_BLOCKS = 1000;

type Ip = { v: 4 | 6; n: bigint };
type Network = Ip & { prefix: number };

const bitsOf = (v: 4 | 6) => (v === 4 ? 32 : 128);

function parseV4(s: string): bigint | null {
  const parts = s.split(".");
  if (parts.length !== 4) return null;
  let n = BigInt(0);
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p) || Number(p) > 255) return null;
    n = (n << BigInt(8)) | BigInt(Number(p));
  }
  return n;
}

function parseV6(s: string): bigint | null {
  if (!/^[0-9a-f:.]+$/i.test(s) || s.split("::").length > 2) return null;
  let tail4: bigint | null = null;
  const lastColon = s.lastIndexOf(":");
  if (s.slice(lastColon + 1).includes(".")) {
    tail4 = parseV4(s.slice(lastColon + 1));
    if (tail4 === null) return null;
    s = s.slice(0, lastColon + 1) + "0:0";
  }
  const [head, rest] = s.split("::");
  const groups = (x: string | undefined) => (x ? x.split(":") : []);
  const left = groups(head);
  const right = groups(rest);
  const fill = rest === undefined ? 0 : 8 - left.length - right.length;
  if (rest === undefined ? left.length !== 8 : fill < 1) return null;
  const all = [...left, ...Array<string>(fill).fill("0"), ...right];
  let n = BigInt(0);
  for (const g of all) {
    if (!/^[0-9a-f]{1,4}$/i.test(g)) return null;
    n = (n << BigInt(16)) | BigInt(parseInt(g, 16));
  }
  if (tail4 !== null) n = (n >> BigInt(32) << BigInt(32)) | tail4;
  return n;
}

export function parseIp(raw: string): Ip | null {
  let s = String(raw ?? "").trim();
  const bracket = /^\[([^\]]+)\](?::\d+)?$/.exec(s);
  if (bracket) s = bracket[1];
  const withPort = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(s);
  if (withPort) s = withPort[1];
  s = s.split("%")[0];
  if (!s) return null;
  if (!s.includes(":")) {
    const n = parseV4(s);
    return n === null ? null : { v: 4, n };
  }
  const n = parseV6(s);
  if (n === null) return null;
  if (n >> BigInt(32) === BigInt(0xffff)) return { v: 4, n: n & BigInt(0xffffffff) };
  return { v: 6, n };
}

function formatIp({ v, n }: Ip): string {
  if (v === 4) return [24, 16, 8, 0].map((s) => String(Number((n >> BigInt(s)) & BigInt(255)))).join(".");
  const groups = Array.from({ length: 8 }, (_, i) => Number((n >> BigInt(112 - i * 16)) & BigInt(0xffff)));
  let best = { at: -1, len: 0 };
  for (let i = 0; i < 8; ) {
    if (groups[i] !== 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && groups[j] === 0) j++;
    if (j - i > best.len) best = { at: i, len: j - i };
    i = j;
  }
  const hex = groups.map((g) => g.toString(16));
  if (best.len < 2) return hex.join(":");
  return `${hex.slice(0, best.at).join(":")}::${hex.slice(best.at + best.len).join(":")}`;
}

const mask = (n: bigint, v: 4 | 6, prefix: number) => {
  const host = BigInt(bitsOf(v) - prefix);
  return (n >> host) << host;
};

export function parseNetwork(raw: string): Network {
  const s = String(raw ?? "").trim();
  if (!s) throw badRequest("Type an address to block, like 203.0.113.7.");
  if (s.length > 64) throw badRequest("That isn’t an address Drey understands.");
  let ip: Ip | null;
  let prefix: number | null = null;
  if (/^\d{1,3}(\.(\d{1,3}|\*)){3}$/.test(s) && s.includes("*")) {
    const parts = s.split(".");
    const fixed = parts.findIndex((p) => p === "*");
    if (parts.slice(fixed).some((p) => p !== "*")) throw badRequest("Put the stars at the end, like 203.0.113.*.");
    ip = parseIp(parts.map((p) => (p === "*" ? "0" : p)).join("."));
    prefix = fixed * 8;
  } else if (s.includes("/")) {
    const [addr, bits, extra] = s.split("/");
    if (extra !== undefined || !/^\d{1,3}$/.test(bits ?? "")) throw badRequest("Write a range like 203.0.113.0/24.");
    ip = parseIp(addr);
    prefix = Number(bits);
  } else {
    ip = parseIp(s);
  }
  if (!ip) throw badRequest("That isn’t an address Drey understands. Try one like 203.0.113.7 or 2001:db8::7.");
  const bits = bitsOf(ip.v);
  prefix ??= bits;
  if (prefix > bits) throw badRequest(`A range can end in /${bits} at most.`);
  const widest = ip.v === 4 ? 8 : 16;
  if (prefix < widest) throw badRequest(`That range is too wide to block. Use /${widest} or narrower.`);
  return { v: ip.v, n: mask(ip.n, ip.v, prefix), prefix };
}

export function networkText(net: Network): string {
  const addr = formatIp(net);
  return net.prefix === bitsOf(net.v) ? addr : `${addr}/${net.prefix}`;
}

function contains(net: Network, ip: Ip) {
  return net.v === ip.v && mask(ip.n, ip.v, net.prefix) === net.n;
}

type BlockRow = {
  id: number;
  ip_hash: string | null;
  network: string | null;
  note: string | null;
  report_id: number | null;
  created_at: number;
  refused_count: number;
  last_refused_at: number | null;
};

// Every public request checks the list, so each stored range is parsed once.
const parsedNetworks = new Map<string, Network | null>();

function storedNetwork(text: string): Network | null {
  let net = parsedNetworks.get(text);
  if (net === undefined) {
    try {
      net = parseNetwork(text);
    } catch {
      net = null;
    }
    if (parsedNetworks.size >= MAX_BLOCKS * 2) parsedNetworks.clear();
    parsedNetworks.set(text, net);
  }
  return net;
}

export function blockFor(ip: string): { id: number } | null {
  const d = getDb();
  const exact = d.prepare("select id from blocked_addresses where ip_hash = ?").get(ipHash(ip)) as { id: number } | undefined;
  if (exact) return exact;
  const parsed = parseIp(ip);
  if (!parsed) return null;
  const rows = d.prepare("select id, network from blocked_addresses where network is not null").all() as { id: number; network: string }[];
  for (const r of rows) {
    const net = storedNetwork(r.network);
    if (net && contains(net, parsed)) return { id: r.id };
  }
  return null;
}

export const addressBlocked = () =>
  new HttpError(403, "Links and reports here aren’t available from your address. If you think this is a mistake, get in touch with the owner another way.", "address_blocked");

export function refuseIfBlocked(ip: string) {
  const hit = blockFor(ip);
  if (!hit) return;
  getDb().prepare("update blocked_addresses set refused_count = refused_count + 1, last_refused_at = ? where id = ?").run(now(), hit.id);
  throw addressBlocked();
}

const PUBLIC_LINK_ROOTS = new Set(["links", "album-links", "requests"]);
// The link header stays set after leaving a link page, and signing in must never be refused.
const NEVER_GUARDED = new Set(["auth", "state", "setup", "reset", "invites", "about"]);

export function guardPublicVisit(p: Principal, path: string[], ip: string) {
  if (p.type === "owner" || (p.type === "link" && p.byOwner)) return;
  if (NEVER_GUARDED.has(path[0] ?? "")) return;
  if (p.type !== "link" && !PUBLIC_LINK_ROOTS.has(path[0] ?? "")) return;
  refuseIfBlocked(ip);
}

export function reportAddress(hash: string | null) {
  const known = !!hash && hash !== UNKNOWN_HASH;
  const blocked = known && !!getDb().prepare("select 1 from blocked_addresses where ip_hash = ?").get(hash);
  return { known, blocked };
}

function publicBlock(r: BlockRow) {
  return {
    id: r.id,
    address: r.network,
    fromReport: r.ip_hash !== null,
    note: r.note,
    reportId: r.report_id,
    createdAt: r.created_at,
    refused: r.refused_count,
    lastRefusedAt: r.last_refused_at,
  };
}

export type PublicBlock = ReturnType<typeof publicBlock>;

export function listBlocks(): PublicBlock[] {
  return (getDb().prepare("select * from blocked_addresses order by created_at desc, id desc").all() as BlockRow[]).map(publicBlock);
}

function getBlock(id: number): BlockRow {
  const r = getDb().prepare("select * from blocked_addresses where id = ?").get(id) as BlockRow | undefined;
  if (!r) throw notFound("That address isn’t blocked.");
  return r;
}

function roomForMore() {
  const n = (getDb().prepare("select count(*) as n from blocked_addresses").get() as { n: number }).n;
  if (n >= MAX_BLOCKS) throw badRequest(`You can block up to ${MAX_BLOCKS} addresses. Unblock some old ones first.`);
}

function cleanNote(v: unknown): string | null {
  const t = typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200) : "";
  return t || null;
}

export function blockAddress(input: { address: unknown; note?: unknown }): PublicBlock {
  const net = parseNetwork(String(input.address ?? ""));
  const text = networkText(net);
  const d = getDb();
  if (d.prepare("select 1 from blocked_addresses where network = ?").get(text)) throw badRequest(`${text} is already blocked.`, "already_blocked");
  roomForMore();
  const r = d.prepare("insert into blocked_addresses (network, note, created_at) values (?, ?, ?)").run(text, cleanNote(input.note), now());
  return publicBlock(getBlock(Number(r.lastInsertRowid)));
}

export function blockReportSender(reportId: number): { block: PublicBlock; dismissed: number; dismissedIds: number[]; shareId: number } {
  const d = getDb();
  const report = d
    .prepare("select r.id, r.ip_hash, r.share_id, s.target, b.name as bucket_name from abuse_reports r join shares s on s.id = r.share_id join buckets b on b.id = s.bucket_id where r.id = ?")
    .get(reportId) as { id: number; ip_hash: string | null; share_id: number; target: string; bucket_name: string } | undefined;
  if (!report) throw notFound("That report doesn’t exist.");
  if (!report.ip_hash || report.ip_hash === UNKNOWN_HASH) throw badRequest("Drey couldn’t tell where this report came from, so there’s no address to block.", "address_unknown");
  const hash = report.ip_hash;
  return tx(() => {
    let row = d.prepare("select * from blocked_addresses where ip_hash = ?").get(hash) as BlockRow | undefined;
    if (!row) {
      roomForMore();
      const note = `Sent a report about “${targetLabel(report.bucket_name, report.target)}”`;
      const r = d.prepare("insert into blocked_addresses (ip_hash, note, report_id, created_at) values (?, ?, ?, ?)").run(hash, note, report.id, now());
      row = getBlock(Number(r.lastInsertRowid));
    }
    const dismissedIds = (d.prepare("select id from abuse_reports where ip_hash = ? and status = 'open' order by id").all(hash) as { id: number }[]).map((r) => r.id);
    const mark = d.prepare("update abuse_reports set status = 'dismissed', handled_at = ? where id = ?");
    for (const id of dismissedIds) mark.run(now(), id);
    return { block: publicBlock(row), dismissed: dismissedIds.length, dismissedIds, shareId: report.share_id };
  });
}

export function unblockAddress(id: number): PublicBlock {
  const r = getBlock(id);
  getDb().prepare("delete from blocked_addresses where id = ?").run(id);
  return publicBlock(r);
}

// Undoing a block can reopen that sender's reports, but only ones dismissed since the block.
export function unblockReportSender(reportId: number, reopen?: unknown): { block: PublicBlock; reopened: number } {
  const d = getDb();
  const report = d.prepare("select ip_hash from abuse_reports where id = ?").get(reportId) as { ip_hash: string | null } | undefined;
  if (!report) throw notFound("That report doesn’t exist.");
  const r = report.ip_hash ? (d.prepare("select * from blocked_addresses where ip_hash = ?").get(report.ip_hash) as BlockRow | undefined) : undefined;
  if (!r) throw notFound("That address isn’t blocked.");
  if (reopen !== undefined && (!Array.isArray(reopen) || reopen.length > 500 || !reopen.every((v) => Number.isInteger(v)))) {
    throw badRequest("Expected a list of reports to reopen.");
  }
  return tx(() => {
    const block = unblockAddress(r.id);
    const again = d.prepare("update abuse_reports set status = 'open', handled_at = null where id = ? and ip_hash = ? and status = 'dismissed' and handled_at >= ?");
    let reopened = 0;
    for (const id of (reopen as number[] | undefined) ?? []) reopened += Number(again.run(id, report.ip_hash, r.created_at).changes);
    return { block, reopened };
  });
}
