import http from "node:http";
import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { MAX_ATTEMPTS, deliverDue, isPrivateAddress, setWebhookTransport, settleWebhooks, signPayload } from "@/lib/webhooks";
import { announceEndedShares } from "@/lib/shares";
import { checkForUpdate, clearUpdateCache, compareVersions, readFeed } from "@/lib/about";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
  delete process.env.DREY_ALLOW_PRIVATE_WEBHOOKS;
  delete process.env.DREY_UPDATE_URL;
  clearUpdateCache();
});
afterEach(async () => {
  await settleWebhooks();
  setWebhookTransport(null);
});
const DAY = 86400_000;

type Received = { headers: http.IncomingHttpHeaders; body: string };

async function receiver(status = 200) {
  const got: Received[] = [];
  let answer = status;
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      got.push({ headers: req.headers, body });
      res.statusCode = answer;
      res.end("ok");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  return { url: `http://127.0.0.1:${port}/hook`, got, setStatus: (s: number) => (answer = s), close: () => new Promise((r) => server.close(r)) };
}

async function signInAs(owner: Client, bucketId: number, email: string, name: string) {
  const s = await owner.post("/shares", { bucket: bucketId, target: "", kind: "user", email, role: "viewer", endsAt: Date.now() + DAY });
  const token = s.data.url.split("/invite/")[1];
  const guest = new Client();
  const r = await guest.post(`/invites/${token}/accept`, { name, password: "long-enough-password" });
  if (r.status !== 200) throw new Error(JSON.stringify(r.data));
  await owner.del(`/shares/${s.data.share.id}`);
  return { guest, id: r.data.user.id as number };
}

describe("webhooks", () => {
  it("blocks private and loopback addresses unless allowed", async () => {
    const { owner } = await setupOwner(fake);
    for (const url of ["http://127.0.0.1/x", "http://localhost:8080/x", "http://10.1.2.3/", "http://[::1]/", "http://[::ffff:192.168.1.1]/", "http://169.254.169.254/latest", "ftp://example.com/"]) {
      const r = await owner.post("/webhooks", { url, events: ["file.uploaded"] });
      expect(r.status, url).toBe(400);
    }
    expect((await owner.post("/webhooks", { url: "https://hooks.example.com/x", events: [] })).status).toBe(400);
    expect((await owner.post("/webhooks", { url: "https://hooks.example.com/x", events: ["nope"] })).status).toBe(400);
    expect(isPrivateAddress("8.8.8.8")).toBe(false);
    expect(isPrivateAddress("2606:4700::1111")).toBe(false);
    expect(isPrivateAddress("fd00::1")).toBe(true);
    expect(isPrivateAddress("::ffff:7f00:1")).toBe(true);
    process.env.DREY_ALLOW_PRIVATE_WEBHOOKS = "1";
    expect((await owner.post("/webhooks", { url: "http://127.0.0.1:9/x", events: ["file.uploaded"] })).status).toBe(200);
  });

  it("refuses to send to a private address at delivery time", async () => {
    const { owner } = await setupOwner(fake);
    process.env.DREY_ALLOW_PRIVATE_WEBHOOKS = "1";
    const rx = await receiver();
    const w = await owner.post("/webhooks", { url: rx.url, events: ["signin"] });
    delete process.env.DREY_ALLOW_PRIVATE_WEBHOOKS;
    const t = await owner.post(`/webhooks/${w.data.webhook.id}/test`);
    expect(t.data.delivery.state).toBe("failed");
    expect(t.data.delivery.error).toMatch(/inside your own network/);
    expect(rx.got).toHaveLength(0);
    await rx.close();
  });

  it("signs deliveries, sends chosen events only and logs status codes", async () => {
    process.env.DREY_ALLOW_PRIVATE_WEBHOOKS = "1";
    const { owner, bucketId } = await setupOwner(fake);
    const rx = await receiver();
    const created = await owner.post("/webhooks", { url: rx.url, events: ["file.uploaded", "share.created", "share.ended"] });
    expect(created.status).toBe(200);
    const secret = created.data.secret as string;
    expect(secret).toMatch(/^whsec_/);
    const hook = created.data.webhook.id;

    const up = await owner.post("/uploads/start", { bucket: bucketId, prefix: "", path: "a.txt", size: 3 });
    fake.put("family-drive", "a.txt", "abc");
    await owner.post(`/uploads/${up.data.id}/complete`, {});
    await owner.post("/files/delete", { bucket: bucketId, keys: ["a.txt"] });
    const link = await owner.post("/shares", { bucket: bucketId, target: "", kind: "link", role: "viewer", endsAt: Date.now() + DAY });
    await owner.del(`/shares/${link.data.share.id}`);
    await settleWebhooks();

    expect(rx.got.map((g) => g.headers["x-drey-event"])).toEqual(["file.uploaded", "share.created", "share.ended"]);
    const first = rx.got[0];
    const ts = Number(first.headers["x-drey-timestamp"]);
    expect(first.headers["x-drey-signature"]).toBe(signPayload(secret, ts, first.body));
    expect(first.headers["x-drey-signature"]).toBe("sha256=" + crypto.createHmac("sha256", secret).update(`${ts}.${first.body}`).digest("hex"));
    const body = JSON.parse(first.body);
    expect(body).toMatchObject({ event: "file.uploaded", data: { storage: "family-drive", path: "a.txt", actor: "Ritika Sen" } });

    const log = await owner.get(`/webhooks/${hook}/deliveries`);
    expect(log.data.deliveries).toHaveLength(3);
    expect(log.data.deliveries.every((d: { statusCode: number; state: string }) => d.statusCode === 200 && d.state === "ok")).toBe(true);
    const list = await owner.get("/webhooks");
    expect(list.data.webhooks[0]).toMatchObject({ enabled: true, failing: 0, lastDelivery: { statusCode: 200 } });
    expect(JSON.stringify(list.data)).not.toContain(secret);

    const rotated = await owner.post(`/webhooks/${hook}/secret`);
    const t = await owner.post(`/webhooks/${hook}/test`);
    expect(t.data.delivery).toMatchObject({ event: "ping", state: "ok", statusCode: 200 });
    const ping = rx.got.at(-1)!;
    expect(ping.headers["x-drey-signature"]).toBe(signPayload(rotated.data.secret, Number(ping.headers["x-drey-timestamp"]), ping.body));
    await rx.close();
  });

  it("sends share.ended once when a share runs out on its own, and again after an extension", async () => {
    process.env.DREY_ALLOW_PRIVATE_WEBHOOKS = "1";
    const { owner, bucketId } = await setupOwner(fake);
    const rx = await receiver();
    await owner.post("/webhooks", { url: rx.url, events: ["share.ended"] });
    const link = await owner.post("/shares", { bucket: bucketId, target: "", kind: "link", role: "viewer", endsAt: Date.now() + DAY });
    const old = await owner.post("/shares", { bucket: bucketId, target: "", kind: "link", role: "viewer", endsAt: Date.now() + DAY });
    getDb().prepare("update shares set ends_at = ? where id = ?").run(Date.now() - 1000, link.data.share.id);
    getDb().prepare("update shares set ends_at = ? where id = ?").run(Date.now() - 3 * DAY, old.data.share.id);
    expect(announceEndedShares()).toBe(1);
    expect(announceEndedShares()).toBe(0);
    await settleWebhooks();
    expect(rx.got).toHaveLength(1);
    expect(JSON.parse(rx.got[0].body)).toMatchObject({ event: "share.ended", data: { storage: "family-drive", detail: { reason: "ended" } } });

    await owner.patch(`/shares/${link.data.share.id}`, { endsAt: Date.now() + DAY });
    getDb().prepare("update shares set ends_at = ? where id = ?").run(Date.now() - 1000, link.data.share.id);
    expect(announceEndedShares()).toBe(1);
    await settleWebhooks();
    expect(rx.got).toHaveLength(2);
    await rx.close();
  });

  it("retries with backoff, then pauses; resend and resume work", async () => {
    const { owner } = await setupOwner(fake);
    const calls: string[] = [];
    let status = 503;
    setWebhookTransport(async (url) => {
      calls.push(url);
      return { status };
    });
    const w = await owner.post("/webhooks", { url: "https://hooks.example.com/drey", events: ["signin"] });
    const hook = w.data.webhook.id;
    await new Client().post("/auth/signin", { email: "ritika@example.com", password: "correct-horse-staple" });
    await settleWebhooks();
    let [d] = (await owner.get(`/webhooks/${hook}/deliveries`)).data.deliveries;
    expect(d).toMatchObject({ state: "pending", attempts: 1, statusCode: 503 });
    expect(d.nextAt - Date.now()).toBeGreaterThan(20_000);

    for (let i = 1; i < MAX_ATTEMPTS; i++) {
      getDb().prepare("update webhook_deliveries set next_at = 0 where id = ?").run(d.id);
      await deliverDue();
    }
    [d] = (await owner.get(`/webhooks/${hook}/deliveries`)).data.deliveries;
    expect(d).toMatchObject({ state: "failed", attempts: MAX_ATTEMPTS });
    const list = (await owner.get("/webhooks")).data.webhooks[0];
    expect(list).toMatchObject({ enabled: false, pausedReason: "failing" });
    expect(list.failing).toBeGreaterThanOrEqual(MAX_ATTEMPTS);
    expect(calls).toHaveLength(MAX_ATTEMPTS);

    status = 204;
    const again = await owner.post(`/webhooks/${hook}/deliveries/${d.id}/resend`);
    expect(again.data.delivery.state).toBe("pending");
    await owner.patch(`/webhooks/${hook}`, { enabled: true });
    await settleWebhooks();
    const after = (await owner.get(`/webhooks/${hook}/deliveries`)).data.deliveries;
    expect(after[0]).toMatchObject({ state: "ok", statusCode: 204, event: "signin" });

    await owner.patch(`/webhooks/${hook}`, { enabled: false });
    await new Client().post("/auth/signin", { email: "ritika@example.com", password: "correct-horse-staple" });
    await settleWebhooks();
    expect((await owner.get(`/webhooks/${hook}/deliveries`)).data.deliveries).toHaveLength(after.length);
    expect((await owner.del(`/webhooks/${hook}`)).status).toBe(200);
    expect((await owner.get("/webhooks")).data.webhooks).toHaveLength(0);
  });

  it("is for the owner only", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const { guest } = await signInAs(owner, bucketId, "dev@example.com", "Dev Sen");
    expect((await guest.get("/webhooks")).status).toBe(403);
    expect((await guest.post("/webhooks", { url: "https://hooks.example.com/x", events: ["signin"] })).status).toBe(403);
    expect((await new Client().get("/status")).status).toBe(401);
    expect((await guest.get("/about")).status).toBe(403);
    expect((await guest.get("/groups")).status).toBe(403);
  });
});

describe("groups", () => {
  it("gives every member access through a group share", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Wedding/a.jpg", "a");
    fake.put("family-drive", "Private/tax.pdf", "t");
    await scan(owner, bucketId);
    const dev = await signInAs(owner, bucketId, "dev@example.com", "Dev Sen");
    const mita = await signInAs(owner, bucketId, "mita@example.com", "Mita Sen");
    expect((await dev.guest.get(`/list?bucket=${bucketId}&prefix=Wedding/`)).status).toBe(403);

    expect((await owner.post("/groups", { name: " " })).status).toBe(400);
    expect((await owner.post("/groups", { name: "Family", members: [999] })).status).toBe(400);
    const g = await owner.post("/groups", { name: "Family", members: [dev.id] });
    expect(g.status).toBe(200);
    expect((await owner.post("/groups", { name: "family" })).status).toBe(409);
    const groupId = g.data.group.id;

    expect((await owner.post(`/groups/${groupId}/shares`, { bucket: bucketId, target: "Wedding/", role: "viewer", endsAt: Date.now() - 1 })).status).toBe(400);
    const s = await owner.post(`/groups/${groupId}/shares`, { bucket: bucketId, target: "Wedding/", role: "viewer", endsAt: Date.now() + 30 * DAY });
    expect(s.status).toBe(200);
    expect(s.data.share).toMatchObject({ group: { id: groupId, name: "Family" }, person: { name: "Family" }, status: "active" });

    expect((await dev.guest.get(`/list?bucket=${bucketId}&prefix=Wedding/`)).status).toBe(200);
    expect((await dev.guest.get(`/list?bucket=${bucketId}&prefix=Private/`)).status).toBe(403);
    expect((await mita.guest.get(`/list?bucket=${bucketId}&prefix=Wedding/`)).status).toBe(403);
    const mine = await dev.guest.get("/shared-with-me");
    expect(mine.data.shares.map((x: { target: string }) => x.target)).toEqual(["Wedding/"]);

    await owner.patch(`/groups/${groupId}`, { members: [mita.id] });
    expect((await mita.guest.get(`/list?bucket=${bucketId}&prefix=Wedding/`)).status).toBe(200);
    expect((await dev.guest.get(`/list?bucket=${bucketId}&prefix=Wedding/`)).status).toBe(403);

    const people = await owner.get("/people");
    expect(people.data.invites).toHaveLength(0);
    const groups = await owner.get("/groups");
    expect(groups.data.groups[0]).toMatchObject({ name: "Family", members: [{ name: "Mita Sen" }], shares: [{ target: "Wedding/" }] });
    expect(groups.data.guests).toHaveLength(2);

    await owner.patch(`/groups/${groupId}`, { name: "Sen family" });
    expect((await owner.get("/shares")).data.shares.find((x: { id: number }) => x.id === s.data.share.id).person.name).toBe("Sen family");

    await owner.del(`/groups/${groupId}`);
    expect((await mita.guest.get(`/list?bucket=${bucketId}&prefix=Wedding/`)).status).toBe(403);
    expect((await owner.get("/groups")).data.groups).toHaveLength(0);
  });

  it("stopping a group share removes access for members", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Wedding/a.jpg", "a");
    await scan(owner, bucketId);
    const dev = await signInAs(owner, bucketId, "dev@example.com", "Dev Sen");
    const g = await owner.post("/groups", { name: "Cousins", members: [dev.id] });
    const s = await owner.post(`/groups/${g.data.group.id}/shares`, { bucket: bucketId, target: "Wedding/", role: "uploader", endsAt: Date.now() + DAY });
    expect((await dev.guest.get(`/list?bucket=${bucketId}&prefix=Wedding/`)).status).toBe(200);
    await owner.del(`/shares/${s.data.share.id}`);
    expect((await dev.guest.get(`/list?bucket=${bucketId}&prefix=Wedding/`)).status).toBe(403);
  });
});

describe("status", () => {
  it("reports database, storage, index, disk and worker honestly", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    await scan(owner, bucketId);
    let r = await owner.get("/status");
    expect(r.status).toBe(200);
    const ids = r.data.checks.map((c: { id: string }) => c.id);
    expect(ids).toEqual(["server", "database", "disk", "worker", `storage-${bucketId}`, `scan-${bucketId}`]);
    const byId = (id: string) => r.data.checks.find((c: { id: string }) => c.id === id);
    expect(byId("database").tone).toBe("ok");
    expect(byId(`storage-${bucketId}`)).toMatchObject({ tone: "ok", state: "Working" });
    expect(byId(`scan-${bucketId}`)).toMatchObject({ tone: "ok", state: "Up to date" });
    expect(byId("worker")).toMatchObject({ tone: "idle", state: "Off" });
    expect(byId("disk").note).toMatch(/free of/);

    fake.buckets.delete("family-drive");
    r = await owner.get("/status");
    expect(byId(`storage-${bucketId}`)).toMatchObject({ tone: "bad", state: "Can't reach", fix: { href: "/settings/storage" } });
    expect(r.data.overall).toBe("bad");
  });
});

describe("about and update", () => {
  it("shows the version and checks a release feed only when one is set", async () => {
    const { owner } = await setupOwner(fake);
    const pkg = (await import("../package.json")).default;
    const about = await owner.get("/about");
    expect(about.data).toMatchObject({ version: pkg.version, licence: "AGPL-3.0", updateFeed: false });
    expect((await owner.post("/about/check")).data.update).toEqual({ state: "off" });

    process.env.DREY_UPDATE_URL = "https://releases.example.com/latest.json";
    const feed = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    let u = await checkForUpdate({ force: true, fetcher: feed({ tag_name: "v99.0.0", body: "Notes\n- Faster thumbnails\n* Backup resumes", html_url: "https://example.com/r" }) });
    expect(u).toMatchObject({ state: "available", latest: "99.0.0", notes: ["Faster thumbnails", "Backup resumes"], url: "https://example.com/r" });
    u = await checkForUpdate({ force: true, fetcher: feed({ version: pkg.version }) });
    expect(u.state).toBe("current");
    u = await checkForUpdate({ force: true, fetcher: feed({}, 500) });
    expect(u).toMatchObject({ state: "error" });
    u = await checkForUpdate({ force: true, fetcher: feed({ version: "not a version" }) });
    expect(u.state).toBe("error");
    expect(readFeed([{ tag_name: "v2.0.0-beta.1", prerelease: true }, { tag_name: "v1.9.0" }])?.version).toBe("1.9.0");
    expect(compareVersions("1.10.0", "1.9.9")).toBe(1);
    expect(compareVersions("1.0.0-beta", "1.0.0")).toBe(-1);
    expect(compareVersions("v1.2", "1.2.0")).toBe(0);
  });
});
