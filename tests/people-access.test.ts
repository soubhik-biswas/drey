import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";

const DAY = 86400_000;
let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

async function drive() {
  const ctx = await setupOwner(fake);
  fake.put("family-drive", "Photos/2026/goa.jpg", "a");
  fake.put("family-drive", "Wedding/haldi.jpg", "b");
  fake.put("family-drive", "Private/tax.pdf", "c");
  await scan(ctx.owner, ctx.bucketId);
  return ctx;
}

type Ctx = Awaited<ReturnType<typeof drive>>;

async function share(ctx: Ctx, email: string, target: string, role = "viewer", days = 30) {
  const r = await ctx.owner.post("/shares", { bucket: ctx.bucketId, target, kind: "user", email, role, endsAt: Date.now() + days * DAY });
  expect(r.status).toBe(200);
  return r.data as { share: { id: number }; url: string };
}

async function guest(ctx: Ctx, email: string, name: string, target = "Wedding/") {
  const s = await share(ctx, email, target);
  const client = new Client();
  const r = await client.post(`/invites/${s.url.split("/invite/")[1]}/accept`, { name, password: "long-enough-password" });
  expect(r.status).toBe(200);
  return { client, id: r.data.user.id as number, shareId: s.share.id };
}

const actions = () => getDb().prepare("select action, key, detail from activity order by id").all() as { action: string; key: string | null; detail: string | null }[];

describe("removing a person", () => {
  it("keeps a trail of the shares that went with them", async () => {
    const ctx = await drive();
    const dev = await guest(ctx, "dev@example.com", "Dev Sen");
    await share(ctx, "dev@example.com", "Photos/", "editor");
    expect((await ctx.owner.del(`/people/${dev.id}`)).status).toBe(200);
    expect(getDb().prepare("select count(*) as n from shares where user_id = ?").get(dev.id)).toEqual({ n: 0 });
    const stops = actions().filter((a) => a.action === "share.stop");
    expect(stops.map((a) => a.key).sort()).toEqual(["Photos/", "Wedding/"]);
    for (const a of stops) expect(JSON.parse(a.detail!)).toEqual({ reason: "person removed", email: "dev@example.com" });
    expect(actions().at(-1)?.action).toBe("people.remove");
  });

  it("changes nothing when the removal fails part way", async () => {
    const ctx = await drive();
    const dev = await guest(ctx, "dev@example.com", "Dev Sen");
    getDb().exec("create trigger no_removal before delete on users begin select raise(abort, 'blocked'); end");
    const before = actions().length;
    expect((await ctx.owner.del(`/people/${dev.id}`)).status).toBe(500);
    expect(actions()).toHaveLength(before);
    expect((await dev.client.get("/shared-with-me")).status).toBe(200);
  });
});

describe("deleting a group", () => {
  it("writes each of its live shares to Activity", async () => {
    const ctx = await drive();
    const dev = await guest(ctx, "dev@example.com", "Dev Sen");
    const g = (await ctx.owner.post("/groups", { name: "Family", members: [dev.id] })).data.group;
    await ctx.owner.post(`/groups/${g.id}/shares`, { bucket: ctx.bucketId, target: "Photos/", role: "viewer", endsAt: Date.now() + DAY });
    expect((await ctx.owner.del(`/groups/${g.id}`)).status).toBe(200);
    const stop = actions().find((a) => a.action === "share.stop");
    expect(stop).toMatchObject({ key: "Photos/" });
    expect(JSON.parse(stop!.detail!)).toEqual({ reason: "group deleted", group: "Family" });
  });
});

describe("the groups list", () => {
  it("keeps a group's shares that ended in the last 30 days, after its live ones, so they can be extended", async () => {
    const ctx = await drive();
    const dev = await guest(ctx, "dev@example.com", "Dev Sen");
    const g = (await ctx.owner.post("/groups", { name: "Family", members: [dev.id] })).data.group;
    const give = async (target: string, days: number) => {
      const r = await ctx.owner.post(`/groups/${g.id}/shares`, { bucket: ctx.bucketId, target, role: "viewer", endsAt: Date.now() + days * DAY });
      expect(r.status).toBe(200);
      return r.data.share.id as number;
    };
    const ends = (id: number, at: number) => getDb().prepare("update shares set ends_at = ? where id = ?").run(at, id);
    await give("", 60);
    await give("Photos/", 20);
    const lately = await give("Wedding/", 5);
    const earlier = await give("Photos/2026/", 5);
    const longAgo = await give("Private/", 5);
    const stopped = await give("Wedding/haldi.jpg", 5);
    ends(lately, Date.now() - 2 * DAY);
    ends(earlier, Date.now() - 9 * DAY);
    ends(longAgo, Date.now() - 40 * DAY);
    await ctx.owner.del(`/shares/${stopped}`);

    const shown = async () => (await ctx.owner.get("/groups")).data.groups[0].shares.map((x: { target: string; status: string }) => [x.target, x.status]);
    expect(await shown()).toEqual([
      ["Photos/", "active"],
      ["", "active"],
      ["Wedding/", "ended"],
      ["Photos/2026/", "ended"],
    ]);

    expect((await ctx.owner.patch(`/shares/${earlier}`, { endsAt: Date.now() + 3 * DAY })).status).toBe(200);
    expect(await shown()).toEqual([
      ["Photos/2026/", "ending"],
      ["Photos/", "active"],
      ["", "active"],
      ["Wedding/", "ended"],
    ]);
  });
});

describe("the people list", () => {
  it("shows access through groups next to a person's own shares", async () => {
    const ctx = await drive();
    const dev = await guest(ctx, "dev@example.com", "Dev Sen");
    const g = (await ctx.owner.post("/groups", { name: "Family", members: [dev.id] })).data.group;
    await ctx.owner.post(`/groups/${g.id}/shares`, { bucket: ctx.bucketId, target: "Photos/", role: "editor", endsAt: Date.now() + DAY });
    const person = (await ctx.owner.get("/people")).data.people[0];
    expect(person.groups).toEqual([{ id: g.id, name: "Family" }]);
    expect(person.status).toBe("active");
    expect(person.access.map((a: { target: string; via: unknown; role: string }) => [a.target, a.role, a.via])).toEqual([
      ["Wedding/", "viewer", null],
      ["Photos/", "editor", { group: { id: g.id, name: "Family" } }],
    ]);
  });

  it("lists a guest whose only access is through a group as active", async () => {
    const ctx = await drive();
    const dev = await guest(ctx, "dev@example.com", "Dev Sen");
    await ctx.owner.del(`/shares/${dev.shareId}`);
    expect((await ctx.owner.get("/people")).data.people[0].status).toBe("no-shares");
    const g = (await ctx.owner.post("/groups", { name: "Family", members: [dev.id] })).data.group;
    await ctx.owner.post(`/groups/${g.id}/shares`, { bucket: ctx.bucketId, target: "Photos/", role: "viewer", endsAt: Date.now() + DAY });
    const person = (await ctx.owner.get("/people")).data.people[0];
    expect(person.status).toBe("active");
    expect(person.access).toHaveLength(1);
  });

  it("keeps shares that ended in the last 30 days, so they can be extended", async () => {
    const ctx = await drive();
    const dev = await guest(ctx, "dev@example.com", "Dev Sen");
    const old = await share(ctx, "dev@example.com", "Photos/");
    getDb().prepare("update shares set ends_at = ? where id = ?").run(Date.now() - 2 * DAY, dev.shareId);
    getDb().prepare("update shares set ends_at = ? where id = ?").run(Date.now() - 40 * DAY, old.share.id);
    const person = (await ctx.owner.get("/people")).data.people[0];
    expect(person.access.map((a: { target: string; status: string }) => [a.target, a.status])).toEqual([["Wedding/", "ended"]]);
    expect(person.status).toBe("no-shares");
    expect((await ctx.owner.patch(`/shares/${dev.shareId}`, { endsAt: Date.now() + 20 * DAY })).status).toBe(200);
    expect((await ctx.owner.get("/people")).data.people[0].access[0].status).toBe("active");
  });

  it("groups waiting invites by email", async () => {
    const ctx = await drive();
    await share(ctx, "mita@example.com", "Wedding/");
    await share(ctx, "Mita@Example.com", "Photos/", "editor");
    const ended = await share(ctx, "mita@example.com", "Private/");
    getDb().prepare("update shares set ends_at = ? where id = ?").run(Date.now() - DAY, ended.share.id);
    await share(ctx, "amar@example.com", "Wedding/");
    const data = (await ctx.owner.get("/people")).data;
    expect(data.pending).toBeUndefined();
    expect(data.invites.map((i: { email: string }) => i.email)).toEqual(["amar@example.com", "mita@example.com"]);
    const mita = data.invites[1];
    expect(mita.byEmail).toBe(false);
    expect(mita.linkEndsAt).toBeGreaterThan(Date.now());
    expect(mita.access.map((a: { target: string; status: string }) => [a.target, a.status])).toEqual([
      ["Photos/", "pending"],
      ["Private/", "ended"],
      ["Wedding/", "pending"],
    ]);
    expect(mita.access[0].invite.endsAt).toBeGreaterThan(Date.now());
  });

  it("names the person or group on share changes in Activity", async () => {
    const ctx = await drive();
    const s = await share(ctx, "mita@example.com", "Wedding/");
    await ctx.owner.patch(`/shares/${s.share.id}`, { role: "editor" });
    await ctx.owner.del(`/shares/${s.share.id}`);
    const rows = actions().filter((a) => a.action === "share.update" || a.action === "share.stop");
    expect(rows.map((a) => JSON.parse(a.detail!).email)).toEqual(["mita@example.com", "mita@example.com"]);
  });
});

describe("inviting again", () => {
  it("clears the reminder marks, so the new end date gets its own reminder", async () => {
    const ctx = await drive();
    const s = await share(ctx, "mita@example.com", "Wedding/");
    getDb().prepare("update shares set reminded_at = ?, ended_sent_at = ? where id = ?").run(Date.now(), Date.now(), s.share.id);
    const again = await share(ctx, "mita@example.com", "Wedding/", "viewer", 60);
    expect(again.share.id).toBe(s.share.id);
    expect(getDb().prepare("select reminded_at, ended_sent_at from shares where id = ?").get(s.share.id)).toEqual({ reminded_at: null, ended_sent_at: null });
  });
});

describe("access through a parent folder", () => {
  it("lists live shares on the folders above, and the whole storage", async () => {
    const ctx = await drive();
    const whole = await share(ctx, "amar@example.com", "");
    const photos = await share(ctx, "mita@example.com", "Photos/", "editor");
    await share(ctx, "dev@example.com", "Photos/2026/");
    await share(ctx, "neha@example.com", "Wedding/");
    const ended = await share(ctx, "ravi@example.com", "Photos/");
    getDb().prepare("update shares set ends_at = ? where id = ?").run(Date.now() - DAY, ended.share.id);
    const r = await ctx.owner.get(`/shares?bucket=${ctx.bucketId}&ancestorsOf=${encodeURIComponent("Photos/2026/")}`);
    expect(r.status).toBe(200);
    expect(r.data.shares.map((x: { id: number }) => x.id).sort()).toEqual([whole.share.id, photos.share.id].sort());
    const file = await ctx.owner.get(`/shares?bucket=${ctx.bucketId}&ancestorsOf=${encodeURIComponent("Photos/2026/goa.jpg")}`);
    expect(file.data.shares).toHaveLength(3);
    expect((await ctx.owner.get(`/shares?bucket=${ctx.bucketId}&ancestorsOf=`)).data.shares).toHaveLength(0);
  });

  it("is for the owner only and needs a storage", async () => {
    const ctx = await drive();
    const dev = await guest(ctx, "dev@example.com", "Dev Sen");
    expect((await dev.client.get(`/shares?bucket=${ctx.bucketId}&ancestorsOf=Wedding/`)).status).toBe(403);
    expect((await ctx.owner.get(`/shares?ancestorsOf=Wedding/`)).status).toBe(400);
  });
});
