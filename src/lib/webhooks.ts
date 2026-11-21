import crypto from "node:crypto";
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { getDb, now } from "./db";
import { decrypt, encrypt, randomToken } from "./crypto";
import { badRequest, notFound } from "./errors";
import { appVersion } from "./about";

export const WEBHOOK_EVENTS = ["file.uploaded", "file.deleted", "share.created", "share.ended", "signin"] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

const ACTION_EVENTS: Record<string, WebhookEvent> = {
  "file.upload": "file.uploaded",
  "file.delete": "file.deleted",
  "share.link": "share.created",
  "share.invite": "share.created",
  "share.group": "share.created",
  "share.stop": "share.ended",
  "share.expire": "share.ended",
  "auth.signin": "signin",
};

export const RETRY_DELAYS = [30_000, 120_000, 600_000, 3600_000, 3 * 3600_000, 6 * 3600_000, 12 * 3600_000];
export const MAX_ATTEMPTS = RETRY_DELAYS.length + 1;
const TIMEOUT_MS = 10_000;
const KEEP_DELIVERIES = 200;

export type WebhookRow = {
  id: number;
  url: string;
  events: string;
  secret_enc: string;
  enabled: number;
  paused_reason: string | null;
  created_at: number;
  updated_at: number | null;
};

export type DeliveryRow = {
  id: number;
  webhook_id: number;
  event: string;
  payload: string;
  state: "pending" | "ok" | "failed";
  attempts: number;
  next_at: number | null;
  status_code: number | null;
  error: string | null;
  duration_ms: number | null;
  created_at: number;
  last_attempt_at: number | null;
};

export type SendResult = { status: number | null; error: string | null; durationMs: number };
export type Transport = (url: string, body: string, headers: Record<string, string>) => Promise<{ status: number }>;

export const allowPrivateWebhooks = () => /^(1|true|yes|on)$/i.test(process.env.DREY_ALLOW_PRIVATE_WEBHOOKS ?? "");

const blocked4 = new net.BlockList();
for (const [addr, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  blocked4.addSubnet(addr, bits, "ipv4");

const blocked6 = new net.BlockList();
for (const [addr, bits] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
  ["2001:db8::", 32],
  ["100::", 64],
] as const)
  blocked6.addSubnet(addr, bits, "ipv6");

function expand6(ip: string): number[] | null {
  let s = ip.toLowerCase().split("%")[0];
  const v4 = s.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const p = v4[1].split(".").map(Number);
    s = s.slice(0, -v4[1].length) + ((p[0] << 8) | p[1]).toString(16) + ":" + ((p[2] << 8) | p[3]).toString(16);
  }
  const [head, tail] = s.split("::");
  const h = head ? head.split(":") : [];
  const t = tail !== undefined && tail ? tail.split(":") : [];
  const fill = s.includes("::") ? 8 - h.length - t.length : 0;
  const groups = [...h, ...Array(fill).fill("0"), ...t].map((g) => parseInt(g || "0", 16));
  return groups.length === 8 && groups.every((g) => Number.isFinite(g)) ? groups : null;
}

export function isPrivateAddress(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) return blocked4.check(ip, "ipv4");
  if (family !== 6) return true;
  const g = expand6(ip);
  if (!g) return true;
  const embedded = (a: number, b: number) => `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) return isPrivateAddress(embedded(g[6], g[7]));
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return isPrivateAddress(embedded(g[6], g[7]));
  if (g[0] === 0x2002) return isPrivateAddress(embedded(g[1], g[2]));
  return blocked6.check(ip, "ipv6");
}

const PRIVATE_MESSAGE = "That address points inside your own network. Drey only sends to public addresses unless DREY_ALLOW_PRIVATE_WEBHOOKS is set on the server.";

function bareHost(url: URL) {
  return url.hostname.replace(/^\[|\]$/g, "");
}

export function parseWebhookUrl(raw: unknown): URL {
  const text = String(raw ?? "").trim();
  if (!text) throw badRequest("Enter the address Drey should send to.");
  if (text.length > 2000) throw badRequest("That address is too long.");
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw badRequest("That isn't a full web address. Start it with https://.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw badRequest("Use an address that starts with https:// or http://.");
  if (url.username || url.password) throw badRequest("Leave the user name and password out of the address. Check the signature header instead.");
  if (!allowPrivateWebhooks()) {
    const host = bareHost(url).toLowerCase();
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) throw badRequest(PRIVATE_MESSAGE);
    if (net.isIP(host) && isPrivateAddress(host)) throw badRequest(PRIVATE_MESSAGE);
  }
  url.hash = "";
  return url;
}

export async function assertPublicHost(url: URL) {
  if (allowPrivateWebhooks()) return;
  const host = bareHost(url);
  if (net.isIP(host)) {
    if (isPrivateAddress(host)) throw badRequest(PRIVATE_MESSAGE);
    return;
  }
  let addrs: dns.LookupAddress[];
  try {
    addrs = await dns.promises.lookup(host, { all: true });
  } catch {
    return;
  }
  if (addrs.some((a) => isPrivateAddress(a.address))) throw badRequest(PRIVATE_MESSAGE);
}

const guardedLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) return callback(err, "", 4);
    const list = addrs as dns.LookupAddress[];
    if (!allowPrivateWebhooks() && list.some((a) => isPrivateAddress(a.address))) {
      return callback(Object.assign(new Error("private address"), { code: "EPRIVATE" }), "", 4);
    }
    if (options.all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
    callback(null, list[0].address, list[0].family);
  });
};

const nodeTransport: Transport = (raw, body, headers) =>
  new Promise((resolve, reject) => {
    const url = new URL(raw);
    const host = bareHost(url);
    if (!allowPrivateWebhooks() && net.isIP(host) && isPrivateAddress(host)) {
      return reject(Object.assign(new Error("private address"), { code: "EPRIVATE" }));
    }
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.request(url, { method: "POST", headers: { ...headers, "Content-Length": String(Buffer.byteLength(body)) }, lookup: guardedLookup, agent: false, timeout: TIMEOUT_MS }, (res) => {
      res.resume();
      res.on("end", () => resolve({ status: res.statusCode ?? 0 }));
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })));
    req.on("error", reject);
    req.end(body);
  });

let transport: Transport = nodeTransport;

export function setWebhookTransport(t: Transport | null) {
  transport = t ?? nodeTransport;
}

function errorMessage(err: unknown): string {
  const e = err as { code?: string; message?: string };
  switch (e?.code) {
    case "EPRIVATE":
      return "Blocked: the address points inside your own network.";
    case "ENOTFOUND":
    case "EAI_AGAIN":
      return "The address couldn't be found.";
    case "ECONNREFUSED":
      return "The server refused the connection.";
    case "ETIMEDOUT":
      return "No answer within 10 seconds.";
    case "ECONNRESET":
      return "The connection dropped.";
    case "CERT_HAS_EXPIRED":
    case "DEPTH_ZERO_SELF_SIGNED_CERT":
    case "SELF_SIGNED_CERT_IN_CHAIN":
    case "UNABLE_TO_VERIFY_LEAF_SIGNATURE":
    case "ERR_TLS_CERT_ALTNAME_INVALID":
      return "The server's HTTPS certificate isn't valid.";
    default:
      return (e?.message ?? "The delivery failed.").slice(0, 200);
  }
}

export function signPayload(secret: string, timestamp: number, body: string): string {
  return "sha256=" + crypto.createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

export function parseEvents(raw: unknown): WebhookEvent[] {
  if (!Array.isArray(raw)) throw badRequest("Pick at least one event.");
  const picked = WEBHOOK_EVENTS.filter((e) => raw.includes(e));
  if (!picked.length || picked.length !== new Set(raw).size) throw badRequest("Pick at least one event from the list.");
  return picked;
}

export const newSecret = () => "whsec_" + randomToken(24);

export function getWebhook(id: number): WebhookRow {
  const w = getDb().prepare("select * from webhooks where id = ?").get(id) as WebhookRow | undefined;
  if (!w) throw notFound("That webhook doesn't exist.");
  return w;
}

export function listWebhooks(): WebhookRow[] {
  return getDb().prepare("select * from webhooks order by created_at").all() as WebhookRow[];
}

export async function createWebhook(input: { url: unknown; events: unknown }) {
  const url = parseWebhookUrl(input.url);
  await assertPublicHost(url);
  const events = parseEvents(input.events);
  if ((getDb().prepare("select count(*) as n from webhooks").get() as { n: number }).n >= 50) throw badRequest("You have 50 webhooks already. Delete one first.");
  const secret = newSecret();
  const r = getDb()
    .prepare("insert into webhooks (url, events, secret_enc, enabled, created_at) values (?, ?, ?, 1, ?)")
    .run(url.toString(), events.join(","), encrypt(secret), now());
  return { webhook: getWebhook(Number(r.lastInsertRowid)), secret };
}

export async function updateWebhook(id: number, patch: { url?: unknown; events?: unknown; enabled?: unknown }) {
  const w = getWebhook(id);
  const d = getDb();
  if (patch.url !== undefined) {
    const url = parseWebhookUrl(patch.url);
    await assertPublicHost(url);
    d.prepare("update webhooks set url = ? where id = ?").run(url.toString(), w.id);
  }
  if (patch.events !== undefined) d.prepare("update webhooks set events = ? where id = ?").run(parseEvents(patch.events).join(","), w.id);
  if (patch.enabled !== undefined) {
    const on = patch.enabled === true;
    d.prepare("update webhooks set enabled = ?, paused_reason = ? where id = ?").run(on ? 1 : 0, on ? null : "owner", w.id);
    if (on) d.prepare("update webhook_deliveries set next_at = ? where webhook_id = ? and state = 'pending'").run(now(), w.id);
  }
  d.prepare("update webhooks set updated_at = ? where id = ?").run(now(), w.id);
  if (patch.enabled === true) kick();
  return getWebhook(w.id);
}

export function rotateSecret(id: number) {
  const w = getWebhook(id);
  const secret = newSecret();
  getDb().prepare("update webhooks set secret_enc = ?, updated_at = ? where id = ?").run(encrypt(secret), now(), w.id);
  return secret;
}

export function deleteWebhook(id: number) {
  getWebhook(id);
  getDb().prepare("delete from webhooks where id = ?").run(id);
}

export function listDeliveries(webhookId: number, limit = 50): DeliveryRow[] {
  return getDb().prepare("select * from webhook_deliveries where webhook_id = ? order by id desc limit ?").all(webhookId, limit) as DeliveryRow[];
}

function failingStreak(webhookId: number): number {
  const rows = getDb().prepare("select state, attempts from webhook_deliveries where webhook_id = ? and attempts > 0 order by id desc limit 20").all(webhookId) as { state: string; attempts: number }[];
  let n = 0;
  for (const r of rows) {
    if (r.state === "ok") break;
    n += r.attempts;
  }
  return n;
}

export function publicWebhook(w: WebhookRow) {
  const last = getDb().prepare("select * from webhook_deliveries where webhook_id = ? and attempts > 0 order by last_attempt_at desc limit 1").get(w.id) as DeliveryRow | undefined;
  const waiting = getDb().prepare("select count(*) as n from webhook_deliveries where webhook_id = ? and state = 'pending'").get(w.id) as { n: number };
  return {
    id: w.id,
    url: w.url,
    host: new URL(w.url).host,
    events: w.events.split(",").filter(Boolean),
    enabled: !!w.enabled,
    pausedReason: w.paused_reason,
    createdAt: w.created_at,
    waiting: waiting.n,
    failing: last && last.state !== "ok" ? failingStreak(w.id) : 0,
    lastDelivery: last ? publicDelivery(last) : null,
  };
}

export function publicDelivery(d: DeliveryRow) {
  return {
    id: d.id,
    event: d.event,
    state: d.state,
    attempts: d.attempts,
    nextAt: d.state === "pending" ? d.next_at : null,
    statusCode: d.status_code,
    error: d.error,
    durationMs: d.duration_ms,
    createdAt: d.created_at,
    lastAttemptAt: d.last_attempt_at,
  };
}

async function send(w: WebhookRow, deliveryId: number, event: string, body: string): Promise<SendResult> {
  const started = Date.now();
  const ts = Math.floor(started / 1000);
  try {
    const res = await transport(w.url, body, {
      "Content-Type": "application/json",
      "User-Agent": `Drey-Webhooks/${appVersion()}`,
      "X-Drey-Event": event,
      "X-Drey-Delivery": String(deliveryId),
      "X-Drey-Timestamp": String(ts),
      "X-Drey-Signature": signPayload(decrypt(w.secret_enc), ts, body),
    });
    const ok = res.status >= 200 && res.status < 300;
    return {
      status: res.status,
      error: ok ? null : res.status >= 300 && res.status < 400 ? "Redirects aren't followed. Use the final address." : `The server answered ${res.status}.`,
      durationMs: Date.now() - started,
    };
  } catch (err) {
    return { status: null, error: errorMessage(err), durationMs: Date.now() - started };
  }
}

const inflight = new Map<number, Promise<void>>();

async function attempt(id: number): Promise<void> {
  const d = getDb().prepare("select * from webhook_deliveries where id = ?").get(id) as DeliveryRow | undefined;
  if (!d || d.state !== "pending") return;
  const w = getDb().prepare("select * from webhooks where id = ?").get(d.webhook_id) as WebhookRow | undefined;
  if (!w) return;
  const r = await send(w, d.id, d.event, d.payload);
  const db = getDb();
  const attempts = d.attempts + 1;
  const ok = r.status !== null && r.status >= 200 && r.status < 300;
  const giveUp = !ok && attempts >= MAX_ATTEMPTS;
  db.prepare("update webhook_deliveries set attempts = ?, state = ?, next_at = ?, status_code = ?, error = ?, duration_ms = ?, last_attempt_at = ? where id = ?").run(
    attempts,
    ok ? "ok" : giveUp ? "failed" : "pending",
    ok || giveUp ? null : now() + RETRY_DELAYS[attempts - 1],
    r.status,
    r.error,
    r.durationMs,
    now(),
    d.id,
  );
  if (giveUp && w.enabled) db.prepare("update webhooks set enabled = 0, paused_reason = 'failing', updated_at = ? where id = ?").run(now(), w.id);
}

function track(id: number) {
  if (inflight.has(id)) return inflight.get(id)!;
  const p = attempt(id)
    .catch((err) => console.error("[drey] webhook:", (err as Error).message))
    .finally(() => inflight.delete(id));
  inflight.set(id, p);
  return p;
}

let lastPrune = 0;

export async function deliverDue(limit = 20) {
  const due = getDb()
    .prepare(
      `select d.id from webhook_deliveries d join webhooks w on w.id = d.webhook_id
       where d.state = 'pending' and w.enabled = 1 and d.next_at <= ? order by d.next_at limit ?`,
    )
    .all(now(), limit) as { id: number }[];
  await Promise.all(due.map((d) => track(d.id)));
  if (now() - lastPrune > 3600_000) {
    lastPrune = now();
    getDb()
      .prepare(
        `delete from webhook_deliveries where state != 'pending' and id in (
           select id from (select id, row_number() over (partition by webhook_id order by id desc) as n from webhook_deliveries) where n > ?)`,
      )
      .run(KEEP_DELIVERIES);
  }
  return due.length;
}

let kicked = false;

function kick() {
  if (kicked) return;
  kicked = true;
  setTimeout(() => {
    kicked = false;
    void deliverDue().catch((err) => console.error("[drey] webhook:", (err as Error).message));
  }, 0).unref?.();
}

export async function settleWebhooks() {
  await new Promise((r) => setTimeout(r, 5));
  while (inflight.size) await Promise.all([...inflight.values()]);
}

export function pendingDeliveryCount(): number {
  return (getDb().prepare("select count(*) as n from webhook_deliveries d join webhooks w on w.id = d.webhook_id where d.state = 'pending' and w.enabled = 1").get() as { n: number }).n;
}

function enqueue(w: WebhookRow, event: string, data: Record<string, unknown>): number {
  const at = now();
  const r = getDb()
    .prepare("insert into webhook_deliveries (webhook_id, event, payload, state, attempts, next_at, created_at) values (?, ?, '', 'pending', 0, ?, ?)")
    .run(w.id, event, at, at);
  const id = Number(r.lastInsertRowid);
  const payload = JSON.stringify({ id, event, at: new Date(at).toISOString(), data });
  getDb().prepare("update webhook_deliveries set payload = ? where id = ?").run(payload, id);
  return id;
}

export function emitActivity(action: string, data: Record<string, unknown>) {
  const event = ACTION_EVENTS[action];
  if (!event) return;
  const hooks = (getDb().prepare("select * from webhooks where enabled = 1").all() as WebhookRow[]).filter((w) => w.events.split(",").includes(event));
  if (!hooks.length) return;
  for (const w of hooks) enqueue(w, event, data);
  kick();
}

export async function testWebhook(id: number) {
  const w = getWebhook(id);
  const deliveryId = enqueue(w, "ping", { message: "A test delivery from Drey." });
  await track(deliveryId);
  const d = getDb().prepare("select * from webhook_deliveries where id = ?").get(deliveryId) as DeliveryRow;
  if (d.state === "pending") getDb().prepare("update webhook_deliveries set state = 'failed', next_at = null where id = ?").run(deliveryId);
  return publicDelivery({ ...d, state: d.state === "pending" ? "failed" : d.state });
}

export async function resendDelivery(webhookId: number, deliveryId: number) {
  const w = getWebhook(webhookId);
  const old = getDb().prepare("select * from webhook_deliveries where id = ? and webhook_id = ?").get(deliveryId, w.id) as DeliveryRow | undefined;
  if (!old) throw notFound("That delivery isn't in the log any more.");
  const data = (JSON.parse(old.payload) as { data?: Record<string, unknown> }).data ?? {};
  const id = enqueue(w, old.event, data);
  if (!w.enabled) return publicDelivery(getDb().prepare("select * from webhook_deliveries where id = ?").get(id) as DeliveryRow);
  await track(id);
  return publicDelivery(getDb().prepare("select * from webhook_deliveries where id = ?").get(id) as DeliveryRow);
}
