import { describe, expect, it, beforeEach } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

const DAY = 86400_000;

async function drive() {
  const ctx = await setupOwner(fake);
  fake.put("family-drive", "Site photos/kitchen.jpg", "a");
  fake.put("family-drive", "Site photos/hall.jpg", "b");
  fake.put("family-drive", "Wedding 2026/haldi.jpg", "c");
  await scan(ctx.owner, ctx.bucketId);
  return ctx;
}

async function guestWith(owner: Client, bucketId: number, target: string, email = "arnab@example.com", name = "Arnab Banerjee") {
  const s = await owner.post("/shares", { bucket: bucketId, target, kind: "user", email, role: "viewer", endsAt: Date.now() + 10 * DAY });
  const guest = new Client();
  await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name, password: "long-enough-pass" });
  return { guest, shareId: s.data.share.id as number };
}

async function link(owner: Client, bucketId: number, target = "Wedding 2026/", endsAt = Date.now() + 10 * DAY) {
  const s = await owner.post("/shares", { bucket: bucketId, target, kind: "link", role: "viewer", endsAt });
  return { token: s.data.url.split("/l/")[1] as string, shareId: s.data.share.id as number };
}

describe("asking for access", () => {
  it("lets a signed-in guest ask, and the owner say yes with a role and end date", async () => {
    const { owner, bucketId } = await drive();
    const { guest } = await guestWith(owner, bucketId, "Wedding 2026/");
    expect((await guest.get(`/list?bucket=${bucketId}&prefix=Site%20photos/`)).status).toBe(403);

    const ask = await guest.post("/access/requests", { bucket: bucketId, target: "Site photos/", message: "Need these to plan the kitchen tiles." });
    expect(ask.status).toBe(200);
    expect(ask.data).toMatchObject({ status: "open", ownerName: "Ritika Sen" });
    const again = await guest.post("/access/requests", { bucket: bucketId, target: "Site photos/" });
    expect(again.status).toBe(200);

    const inbox = await owner.get("/access/requests");
    expect(inbox.data.requests).toHaveLength(1);
    const req = inbox.data.requests[0];
    expect(req).toMatchObject({
      name: "Arnab Banerjee",
      email: "arnab@example.com",
      targetName: "Site photos",
      status: "open",
      guest: true,
      message: "Need these to plan the kitchen tiles.",
    });
    expect((await owner.get("/access/summary")).data.requests).toBe(1);

    expect((await guest.get("/access/requests")).status).toBe(403);
    expect((await guest.post(`/access/requests/${req.id}/approve`, { role: "viewer", endsAt: Date.now() + DAY })).status).toBe(403);

    expect((await owner.post(`/access/requests/${req.id}/approve`, { role: "viewer", endsAt: Date.now() - DAY })).status).toBe(400);
    const yes = await owner.post(`/access/requests/${req.id}/approve`, { role: "viewer", endsAt: Date.now() + 30 * DAY });
    expect(yes.status).toBe(200);
    expect(yes.data.request.status).toBe("approved");
    expect(yes.data.share).toMatchObject({ role: "viewer", target: "Site photos/" });
    expect((await guest.get(`/list?bucket=${bucketId}&prefix=Site%20photos/`)).status).toBe(200);
    expect((await owner.post(`/access/requests/${req.id}/approve`, { role: "viewer", endsAt: Date.now() + DAY })).status).toBe(400);

    const mine = await guest.get(`/access/requests/mine?bucket=${bucketId}&target=${encodeURIComponent("Site photos/")}`);
    expect(mine.data.requests[0]).toMatchObject({ status: "approved", seen: false });
    await guest.post("/access/requests/seen", { ids: [req.id] });
    expect((await guest.get("/access/requests/mine")).data.requests[0].seen).toBe(true);
  });

  it("lets the owner say no and tells the requester in the app", async () => {
    const { owner, bucketId } = await drive();
    const { guest } = await guestWith(owner, bucketId, "Wedding 2026/");
    await guest.post("/access/requests", { bucket: bucketId, target: "Site photos/" });
    const id = (await owner.get("/access/requests")).data.requests[0].id;
    const no = await owner.post(`/access/requests/${id}/decline`);
    expect(no.data.request.status).toBe("declined");
    expect((await guest.get(`/list?bucket=${bucketId}&prefix=Site%20photos/`)).status).toBe(403);
    expect((await guest.get("/access/requests/mine")).data.requests[0].status).toBe("declined");
    expect((await guest.post("/access/requests", { bucket: bucketId, target: "Site photos/" })).data.status).toBe("open");
  });

  it("lets a visitor on an ended link ask with a name and email, which approves into an invite", async () => {
    const { owner, bucketId } = await drive();
    const { token, shareId } = await link(owner, bucketId);
    await owner.del(`/shares/${shareId}`);
    const visitor = new Client({ "x-forwarded-for": "203.0.113.7" });
    expect((await visitor.post("/access/requests", { linkToken: token, name: "", email: "dev@example.com" })).status).toBe(400);
    expect((await visitor.post("/access/requests", { linkToken: token, name: "Dev", email: "not-an-email" })).status).toBe(400);
    expect((await visitor.post("/access/requests", { linkToken: "nope", name: "Dev", email: "dev@example.com" })).status).toBe(404);
    expect((await visitor.post("/access/requests", { bucket: bucketId, target: "Site photos/", name: "Dev", email: "dev@example.com" })).status).toBe(401);
    const ok = await visitor.post("/access/requests", { linkToken: token, name: "Dev Sen", email: "dev@example.com", message: "The link ended" });
    expect(ok.status).toBe(200);
    const req = (await owner.get("/access/requests")).data.requests[0];
    expect(req).toMatchObject({ name: "Dev Sen", targetName: "Wedding 2026", viaLink: true, guest: false });
    const yes = await owner.post(`/access/requests/${req.id}/approve`, { role: "uploader", endsAt: Date.now() + 7 * DAY });
    expect(yes.status).toBe(200);
    expect(yes.data.url).toContain("/invite/");
    expect(yes.data.share.status).toBe("pending");
  });

  it("never lets a visitor overwrite someone else's open request by typing their email", async () => {
    const { owner, bucketId } = await drive();
    const { guest } = await guestWith(owner, bucketId, "Site photos/");
    const { token, shareId } = await link(owner, bucketId);
    await owner.del(`/shares/${shareId}`);
    await guest.post("/access/requests", { linkToken: token, message: "Real reason" });
    const visitor = new Client({ "x-forwarded-for": "192.0.2.44" });
    await visitor.post("/access/requests", { linkToken: token, name: "Mallory", email: "arnab@example.com", message: "Fake reason" });
    const reqs = (await owner.get("/access/requests")).data.requests as { message: string; guest: boolean }[];
    expect(reqs).toHaveLength(2);
    expect(reqs.find((r) => r.guest)?.message).toBe("Real reason");
  });

  it("creates only one share when the owner says yes twice at once", async () => {
    const { owner, bucketId } = await drive();
    const { guest } = await guestWith(owner, bucketId, "Wedding 2026/");
    await guest.post("/access/requests", { bucket: bucketId, target: "Site photos/" });
    const id = (await owner.get("/access/requests")).data.requests[0].id;
    const body = { role: "viewer", endsAt: Date.now() + 30 * DAY };
    const [a, b] = await Promise.all([owner.post(`/access/requests/${id}/approve`, body), owner.post(`/access/requests/${id}/decline`, {})]);
    expect([a.status, b.status].sort()).toEqual([200, 400]);
    const n = (getDb().prepare("select count(*) as n from shares where target = 'Site photos/'").get() as { n: number }).n;
    expect(n).toBe(a.status === 200 ? 1 : 0);
    const failed = await owner.post(`/access/requests/${id}/approve`, body);
    expect(failed.status).toBe(400);
  });

  it("puts a request back to open when saying yes fails", async () => {
    const { owner, bucketId } = await drive();
    const { guest } = await guestWith(owner, bucketId, "Wedding 2026/");
    await guest.post("/access/requests", { bucket: bucketId, target: "Site photos/" });
    const id = (await owner.get("/access/requests")).data.requests[0].id;
    expect((await owner.post(`/access/requests/${id}/approve`, { role: "boss", endsAt: Date.now() + DAY })).status).toBe(400);
    expect((await owner.get("/access/requests")).data.requests[0].status).toBe("open");
  });

  it("rate limits anonymous asks and refuses the owner", async () => {
    const { owner, bucketId } = await drive();
    const { token } = await link(owner, bucketId);
    const visitor = new Client({ "x-forwarded-for": "198.51.100.9" });
    for (let i = 0; i < 5; i++)
      expect((await visitor.post("/access/requests", { linkToken: token, name: "Spam", email: `s${i}@example.com` })).status).toBe(200);
    expect((await visitor.post("/access/requests", { linkToken: token, name: "Spam", email: "s9@example.com" })).status).toBe(429);
    expect((await owner.post("/access/requests", { bucket: bucketId, target: "Site photos/" })).status).toBe(400);
  });
});

describe("abuse reports", () => {
  it("takes a report on a public link and lets the owner pause, resume and end it", async () => {
    const { owner, bucketId } = await drive();
    const { token, shareId } = await link(owner, bucketId);
    const visitor = new Client({ "x-drey-link": token, "x-forwarded-for": "192.0.2.1" });
    expect((await visitor.get(`/list?bucket=${bucketId}&prefix=Wedding%202026/`)).status).toBe(200);

    expect((await visitor.post(`/links/${token}/report`, { reason: "spam" })).status).toBe(400);
    expect((await visitor.post(`/links/${token}/report`, { reason: "other" })).status).toBe(400);
    expect((await visitor.post(`/links/${token}/report`, { reason: "private", email: "bad" })).status).toBe(400);
    const sent = await visitor.post(`/links/${token}/report`, { reason: "private", details: "These are my photos", email: "me@example.com" });
    expect(sent.status).toBe(200);

    expect((await visitor.get("/access/reports")).status).toBe(403);
    const inbox = await owner.get("/access/reports");
    expect(inbox.data.reports).toHaveLength(1);
    const report = inbox.data.reports[0];
    expect(report).toMatchObject({ reason: "private", status: "open", targetName: "Wedding 2026", email: "me@example.com", link: { state: "active" } });

    const paused = await owner.post(`/access/reports/${report.id}/pause`);
    expect(paused.data.share.status).toBe("paused");
    expect(paused.data.reports[0]).toMatchObject({ status: "paused", link: { state: "paused" } });
    expect((await visitor.get(`/links/${token}`)).data.state).toBe("paused");
    expect((await visitor.get(`/list?bucket=${bucketId}&prefix=Wedding%202026/`)).status).toBe(403);

    await owner.post(`/access/links/${shareId}/resume`);
    expect((await visitor.get(`/links/${token}`)).data.state).toBe("ok");
    expect((await visitor.get(`/list?bucket=${bucketId}&prefix=Wedding%202026/`)).status).toBe(200);

    await owner.post(`/access/reports/${report.id}/end`);
    expect((await visitor.get(`/links/${token}`)).data.state).toBe("stopped");
    expect((await visitor.post(`/links/${token}/report`, { reason: "harmful" })).status).toBe(400);
  });

  it("rate limits reports from one address and lets the owner dismiss", async () => {
    const { owner, bucketId } = await drive();
    const { token } = await link(owner, bucketId);
    const visitor = new Client({ "x-forwarded-for": "192.0.2.50" });
    for (let i = 0; i < 5; i++) expect((await visitor.post(`/links/${token}/report`, { reason: "harmful" })).status).toBe(200);
    expect((await visitor.post(`/links/${token}/report`, { reason: "harmful" })).status).toBe(429);
    expect((await owner.get("/access/summary")).data.reports).toBe(5);
    const id = (await owner.get("/access/reports")).data.reports[0].id;
    expect((await owner.post(`/access/reports/${id}/dismiss`)).status).toBe(200);
    expect((await owner.post(`/access/reports/${id}/dismiss`)).status).toBe(400);
    expect((await owner.get("/access/summary")).data.reports).toBe(4);
  });
});

describe("access review", () => {
  it("lists people, links and tokens, keeps and ends them, and tracks progress", async () => {
    const { owner, bucketId } = await drive();
    const { guest } = await guestWith(owner, bucketId, "Wedding 2026/");
    getDb()
      .prepare("update shares set last_used_at = ? where kind = 'user'")
      .run(Date.now() - DAY);
    const { shareId: linkId } = await link(owner, bucketId, "Site photos/");
    const tok = await owner.post("/tokens", { name: "backup-script", role: "uploader" });
    expect(tok.status).toBe(200);

    expect((await guest.get("/access/review")).status).toBe(403);
    const r = await owner.get("/access/review");
    expect(r.data.total).toBe(3);
    expect(r.data.reviewed).toBe(0);
    const kinds = r.data.items.map((i: { kind: string }) => i.kind).sort();
    expect(kinds).toEqual(["link", "person", "token"]);
    const person = r.data.items.find((i: { kind: string }) => i.kind === "person");
    expect(person).toMatchObject({ name: "Arnab Banerjee", targetName: "Wedding 2026", unused: false });
    expect(person.lastUsedAt).toBeGreaterThan(0);
    const token = r.data.items.find((i: { kind: string }) => i.kind === "token");

    const kept = await owner.post("/access/review/keep", { item: person.id });
    expect(kept.data.reviewed).toBe(1);
    expect((await owner.post("/access/review/keep", { item: "share:abc" })).status).toBe(400);

    const ended = await owner.post("/access/review/end", { item: `share:${linkId}` });
    expect(ended.data).toMatchObject({ reviewed: 2, total: 3 });
    expect(ended.data.items).toHaveLength(2);
    await owner.post("/access/review/end", { item: token.id });
    const after = await owner.get("/tokens");
    expect(after.data.tokens).toHaveLength(0);

    const done = await owner.post("/access/review/done");
    expect(done.data.reviewed).toBe(0);
    expect(done.data.settings.due).toBe(false);
    expect(done.data.settings.doneAt).toBeGreaterThan(0);
  });

  it("ends everything unused at once and stores the reminder setting", async () => {
    const { owner, bucketId } = await drive();
    const { shareId } = await link(owner, bucketId);
    getDb()
      .prepare("update shares set created_at = ? where id = ?")
      .run(Date.now() - 30 * DAY, shareId);
    const { shareId: fresh } = await link(owner, bucketId, "Site photos/");
    const r = await owner.post("/access/review/end-unused");
    expect(r.data.ended).toBe(1);
    expect(r.data.items.map((i: { id: string }) => i.id)).toEqual([`share:${fresh}`]);

    expect((await owner.get("/access/review")).data.settings.everyDays).toBe(90);
    expect((await owner.patch("/access/review/settings", { everyDays: 7 })).status).toBe(400);
    const s = await owner.patch("/access/review/settings", { everyDays: 30 });
    expect(s.data.settings.everyDays).toBe(30);
    getDb()
      .prepare("insert into meta (key, value) values ('access_review_done_at', ?) on conflict(key) do update set value = excluded.value")
      .run(String(Date.now() - 31 * DAY));
    expect((await owner.get("/access/summary")).data.review.due).toBe(true);
    expect((await owner.patch("/access/review/settings", { everyDays: 0 })).data.settings.due).toBe(false);
  });
});
