import { beforeEach, describe, expect, it } from "vitest";
import { getDb, MIGRATIONS } from "@/lib/db";
import { sha256 } from "@/lib/crypto";
import { INVITE_LINK_MS } from "@/lib/shares";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";

const DAY = 86400_000;
let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

type Drive = Awaited<ReturnType<typeof setupOwner>>;

async function drive(): Promise<Drive> {
  const ctx = await setupOwner(fake);
  fake.put("family-drive", "Wedding 2026/haldi-01.jpg", "a");
  await scan(ctx.owner, ctx.bucketId);
  return ctx;
}

async function invite(ctx: Drive, email = "ananya@example.com", role = "viewer", endsAt = Date.now() + 30 * DAY) {
  const s = await ctx.owner.post("/shares", { bucket: ctx.bucketId, target: "Wedding 2026/", kind: "user", email, role, endsAt });
  expect(s.status).toBe(200);
  return { ...ctx, share: s.data.share, shareId: s.data.share.id as number, token: (s.data.url as string).split("/invite/")[1] };
}

const invited = async (email?: string, role?: string) => invite(await drive(), email, role);

const tokenOf = (url: string) => url.split("/invite/")[1];
const OWNER = /Ritika|ritika@example\.com|Sen Home/;

describe("invite links that can't be used", () => {
  it("tell a stranger nothing about who owns this Drey", async () => {
    await invited();
    const stranger = new Client();
    const r = await stranger.get("/invites/not-a-real-token");
    expect(r.data).toEqual({ state: "invalid" });
    expect(JSON.stringify(r.data)).not.toMatch(OWNER);
  });

  it("say the same for a used, a stopped and an ended invite", async () => {
    const ctx = await drive();
    const used = await invite(ctx);
    const guest = new Client();
    expect((await guest.post(`/invites/${used.token}/accept`, { name: "Ananya Kar", password: "long-enough-pass" })).status).toBe(200);
    expect((await new Client().get(`/invites/${used.token}`)).data).toEqual({ state: "invalid" });

    const stopped = await invite(ctx, "dev@example.com");
    expect((await stopped.owner.del(`/shares/${stopped.shareId}`)).status).toBe(200);
    expect((await new Client().get(`/invites/${stopped.token}`)).data).toEqual({ state: "invalid" });

    const ended = await invite(ctx, "mita@example.com");
    getDb().prepare("update shares set ends_at = ? where id = ?").run(Date.now() - 1000, ended.shareId);
    expect((await new Client().get(`/invites/${ended.token}`)).data).toEqual({ state: "invalid" });
  });

  it("still show the invitation to the person holding a good link", async () => {
    const { token } = await invited("ananya@example.com", "uploader");
    const info = (await new Client().get(`/invites/${token}`)).data;
    expect(info).toMatchObject({ state: "ok", ownerName: "Ritika Sen", email: "ananya@example.com", role: "uploader", targetName: "Wedding 2026" });
    expect(info.ownerEmail).toBeUndefined();
  });
});

describe("resending and copying an invite", () => {
  it("says the old link was replaced once the invite is sent again, and the new one works", async () => {
    const { owner, shareId, token } = await invited();
    const again = await owner.post(`/shares/${shareId}/resend`, {});
    expect(again.status).toBe(200);
    const old = await new Client().get(`/invites/${token}`);
    expect(old.data).toEqual({ state: "replaced" });
    const refused = await new Client().post(`/invites/${token}/accept`, { name: "Ananya Kar", password: "long-enough-pass" });
    expect(refused.status).toBe(400);
    expect(refused.data.error.message ?? refused.data.error).toMatch(/replaced by a newer one/);
    expect((await new Client().get(`/invites/${tokenOf(again.data.url)}`)).data.state).toBe("ok");
  });

  it("hands out one more link without ending the first", async () => {
    const { owner, shareId, token } = await invited();
    const copy = await owner.post(`/shares/${shareId}/invite-link`, {});
    expect(copy.status).toBe(200);
    expect(copy.data.url).toContain("/invite/");
    expect(tokenOf(copy.data.url)).not.toBe(token);
    expect((await new Client().get(`/invites/${token}`)).data.state).toBe("ok");
    expect((await new Client().get(`/invites/${tokenOf(copy.data.url)}`)).data.state).toBe("ok");
    const guest = new Client();
    expect((await guest.post(`/invites/${tokenOf(copy.data.url)}/accept`, { name: "Ananya Kar", password: "long-enough-pass" })).status).toBe(200);
    expect((await new Client().get(`/invites/${token}`)).data).toEqual({ state: "invalid" });
  });

  it("only lets the owner make a link, and only while the invite is waiting", async () => {
    const { owner, shareId, token } = await invited();
    expect((await new Client().post(`/shares/${shareId}/invite-link`, {})).status).toBe(401);
    const guest = new Client();
    await guest.post(`/invites/${token}/accept`, { name: "Ananya Kar", password: "long-enough-pass" });
    expect((await guest.post(`/shares/${shareId}/invite-link`, {})).status).toBe(403);
    expect((await owner.post(`/shares/${shareId}/invite-link`, {})).status).toBe(400);
  });

  it("keeps only a hash of each link", async () => {
    const { token } = await invited();
    const rows = getDb().prepare("select token_hash from invite_links").all() as { token_hash: string }[];
    expect(rows.map((r) => r.token_hash)).toEqual([sha256(token)]);
    expect(JSON.stringify(getDb().prepare("select * from shares").all())).not.toContain(token);
  });
});

describe("an invite's own life", () => {
  it("gives a new invite seven days and shows it to the owner and the guest", async () => {
    const { owner, token } = await invited();
    const pending = (await owner.get("/people")).data.invites[0].access[0];
    expect(pending.invite.byEmail).toBe(false);
    expect(Math.abs(pending.invite.endsAt - (Date.now() + INVITE_LINK_MS))).toBeLessThan(60_000);
    const info = (await new Client().get(`/invites/${token}`)).data;
    expect(info.linkEndsAt).toBe(pending.invite.endsAt);
  });

  it("never lets the link outlive the share", async () => {
    const endsAt = Date.now() + 2 * DAY;
    const { share } = await invite(await drive(), "ananya@example.com", "viewer", endsAt);
    expect(share.invite.endsAt).toBe(endsAt);
  });

  it("turns a link away after seven days, and a fresh copy works again", async () => {
    const { owner, shareId, token } = await invited();
    getDb().prepare("update invite_links set expires_at = ?").run(Date.now() - 1000);
    expect((await new Client().get(`/invites/${token}`)).data).toEqual({ state: "invalid" });
    expect((await new Client().post(`/invites/${token}/accept`, { name: "Ananya Kar", password: "long-enough-pass" })).status).toBe(400);
    expect((await owner.get("/people")).data.invites[0].access[0].invite.endsAt).toBeLessThan(Date.now());
    const copy = await owner.post(`/shares/${shareId}/invite-link`, {});
    expect((await new Client().get(`/invites/${tokenOf(copy.data.url)}`)).data.state).toBe("ok");
  });

  it("carries invites made before this change across with a week to run", async () => {
    const step = MIGRATIONS.find((m) => m.includes("create table invite_links"))!;
    const { bucketId } = await drive();
    const d = getDb();
    d.exec("drop table invite_links");
    const owner = (d.prepare("select id from users where role = 'owner'").get() as { id: number }).id;
    d.prepare(
      "insert into shares (bucket_id, target, target_type, kind, invite_email, invite_token_hash, role, ends_at, created_by, created_at) values (?, 'Wedding 2026/', 'folder', 'user', 'old@example.com', ?, 'viewer', ?, ?, ?)",
    ).run(bucketId, sha256("old-token"), Date.now() + 90 * DAY, owner, Date.now() - 40 * DAY);
    d.exec(step);
    expect((await new Client().get("/invites/old-token")).data.state).toBe("ok");
    const row = d.prepare("select expires_at from invite_links where token_hash = ?").get(sha256("old-token")) as { expires_at: number };
    expect(Math.abs(row.expires_at - (Date.now() + INVITE_LINK_MS))).toBeLessThan(5_000);
  });
});

describe("the people list", () => {
  it("lists a waiting invite under waiting, not as a guest", async () => {
    const { owner } = await invited();
    const people = (await owner.get("/people")).data;
    expect(people.people).toHaveLength(0);
    expect(people.invites).toHaveLength(1);
  });
});
