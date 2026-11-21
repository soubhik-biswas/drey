import { beforeEach, describe, expect, it } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});
const DAY = 86400_000;

async function withLink(opts: { password?: string } = {}) {
  const ctx = await setupOwner(fake);
  fake.put("family-drive", "Wedding/haldi-01.jpg", "a");
  fake.put("family-drive", "Wedding/haldi-02.jpg", "b");
  await scan(ctx.owner, ctx.bucketId);
  const s = await ctx.owner.post("/shares", { bucket: ctx.bucketId, target: "Wedding/", kind: "link", role: "viewer", endsAt: Date.now() + 10 * DAY, ...opts });
  expect(s.status).toBe(200);
  const token = s.data.url.split("/l/")[1] as string;
  return { ...ctx, token, shareId: s.data.share.id as number, visitor: new Client({ "x-drey-link": token }) };
}

describe("pausing links", () => {
  it("blocks the link's list, file and download routes with a paused state, and resume restores them", async () => {
    const { owner, bucketId, token, shareId, visitor } = await withLink();
    const list = `/list?bucket=${bucketId}&prefix=Wedding/`;
    expect((await visitor.get(list)).status).toBe(200);

    const paused = await owner.patch(`/shares/${shareId}`, { paused: true });
    expect(paused.status).toBe(200);
    expect(paused.data.share).toMatchObject({ status: "paused" });
    expect(paused.data.share.pausedAt).toBeGreaterThan(0);

    const info = await visitor.get(`/links/${token}`);
    expect(info.status).toBe(200);
    expect(info.data).toMatchObject({ state: "paused", ownerName: "Ritika Sen", ownerEmail: "ritika@example.com", target: null });
    expect(info.data.pausedAt).toBe(paused.data.share.pausedAt);

    const refused = [
      await visitor.get(list),
      await visitor.get(`/object?bucket=${bucketId}&key=Wedding/haldi-01.jpg`),
      await visitor.get(`/download?bucket=${bucketId}&key=Wedding/haldi-01.jpg`),
      await visitor.get(`/thumb?bucket=${bucketId}&key=Wedding/haldi-01.jpg`),
      await visitor.get(`/preview?bucket=${bucketId}&key=Wedding/haldi-01.jpg`),
      await visitor.post("/files/download-list", { bucket: bucketId, keys: ["Wedding/"] }),
      await visitor.get(`/photos?bucket=${bucketId}`),
      await visitor.get(`/search?q=haldi`),
      await visitor.get("/buckets"),
    ];
    for (const r of refused) {
      expect(r.status).toBe(403);
      expect(r.data.error.code).toBe("link_paused");
    }

    const resumed = await owner.patch(`/shares/${shareId}`, { paused: false });
    expect(resumed.data.share).toMatchObject({ status: "active", pausedAt: null });
    expect((await visitor.get(`/links/${token}`)).data.state).toBe("ok");
    const back = await visitor.get(list);
    expect(back.status).toBe(200);
    expect(back.data.files.map((f: { name: string }) => f.name)).toEqual(["haldi-01.jpg", "haldi-02.jpg"]);
    expect((await visitor.get(`/download?bucket=${bucketId}&key=Wedding/haldi-01.jpg`)).status).toBe(302);
  });

  it("refuses to unlock a paused password link", async () => {
    const { owner, token, shareId, visitor } = await withLink({ password: "mehendi" });
    await owner.patch(`/shares/${shareId}`, { paused: true });
    const r = await visitor.post(`/links/${token}/unlock`, { password: "mehendi" });
    expect(r.status).toBe(403);
    expect(r.data.error.code).toBe("link_paused");
    await owner.patch(`/shares/${shareId}`, { paused: false });
    expect((await visitor.post(`/links/${token}/unlock`, { password: "mehendi" })).status).toBe(200);
  });

  it("keeps ended and stopped ahead of paused", async () => {
    const { owner, token, shareId, visitor } = await withLink();
    await owner.patch(`/shares/${shareId}`, { paused: true });
    await owner.del(`/shares/${shareId}`);
    expect((await visitor.get(`/links/${token}`)).data.state).toBe("stopped");
    const again = await owner.patch(`/shares/${shareId}`, { paused: false });
    expect(again.status).toBe(400);
  });

  it("lists paused links on the owner's Sharing page", async () => {
    const { owner, shareId } = await withLink();
    await owner.patch(`/shares/${shareId}`, { paused: true });
    const live = await owner.get("/shares");
    expect(live.data.shares.find((s: { id: number }) => s.id === shareId)).toMatchObject({ status: "paused", kind: "link" });
    const all = await owner.get("/shares?all=1");
    expect(all.data.shares.find((s: { id: number }) => s.id === shareId).status).toBe("paused");
  });

  it("logs pause and resume once each in the activity", async () => {
    const { owner, shareId } = await withLink();
    await owner.patch(`/shares/${shareId}`, { paused: true });
    await owner.patch(`/shares/${shareId}`, { paused: true });
    await owner.patch(`/shares/${shareId}`, { paused: false });
    const acts = await owner.get("/activity?action=share.");
    const actions = acts.data.items.map((i: { action: string }) => i.action);
    expect(actions.filter((a: string) => a === "share.pause")).toHaveLength(1);
    expect(actions.filter((a: string) => a === "share.resume")).toHaveLength(1);
    expect(actions).not.toContain("share.update");
    expect(acts.data.items[0]).toMatchObject({ action: "share.resume", key: "Wedding/" });
  });

  it("only lets the owner pause, only links, and only with a true or false", async () => {
    const { owner, bucketId, token, shareId, visitor } = await withLink();
    const invite = await owner.post("/shares", { bucket: bucketId, target: "Wedding/", kind: "user", email: "dev@example.com", role: "editor", endsAt: Date.now() + DAY });
    const guest = new Client();
    expect((await guest.post(`/invites/${invite.data.url.split("/invite/")[1]}/accept`, { name: "Dev Sen", password: "long-enough-pass" })).status).toBe(200);

    expect((await guest.patch(`/shares/${shareId}`, { paused: true })).status).toBe(403);
    expect((await visitor.patch(`/shares/${shareId}`, { paused: true })).status).toBe(403);
    expect((await new Client().patch(`/shares/${shareId}`, { paused: true })).status).toBe(401);
    expect((await visitor.get(`/links/${token}`)).data.state).toBe("ok");

    expect((await owner.patch(`/shares/${shareId}`, { paused: "yes" })).status).toBe(400);
    expect((await owner.patch(`/shares/${invite.data.share.id}`, { paused: true })).status).toBe(400);
    expect((await guest.get(`/list?bucket=${bucketId}&prefix=Wedding/`)).status).toBe(200);
  });

  it("blocks uploads and new folders on a paused uploader link", async () => {
    const ctx = await setupOwner(fake);
    fake.put("family-drive", "Inbox/a.txt", "a");
    await scan(ctx.owner, ctx.bucketId);
    const s = await ctx.owner.post("/shares", { bucket: ctx.bucketId, target: "Inbox/", kind: "link", role: "uploader", endsAt: Date.now() + 10 * DAY });
    const visitor = new Client({ "x-drey-link": s.data.url.split("/l/")[1] });
    const start = { bucket: ctx.bucketId, prefix: "Inbox/", path: "b.txt", size: 5, type: "text/plain" };
    expect((await visitor.post("/uploads/start", start)).status).toBe(200);

    await ctx.owner.patch(`/shares/${s.data.share.id}`, { paused: true });
    for (const r of [await visitor.post("/uploads/start", { ...start, path: "c.txt" }), await visitor.post("/folders", { bucket: ctx.bucketId, prefix: "Inbox/", name: "New" })]) {
      expect(r.status).toBe(403);
      expect(r.data.error.code).toBe("link_paused");
    }
  });

  it("refuses an API token and rolls back a pause sent with a bad end date", async () => {
    const { owner, token, shareId, visitor } = await withLink();
    const t = await owner.post("/tokens", { name: "backup-script", role: "editor" });
    const script = new Client({ authorization: `Bearer ${t.data.token}` });
    expect((await script.patch(`/shares/${shareId}`, { paused: true })).status).toBe(403);

    const bad = await owner.patch(`/shares/${shareId}`, { paused: true, endsAt: Date.now() - DAY });
    expect(bad.status).toBe(400);
    expect((await visitor.get(`/links/${token}`)).data.state).toBe("ok");
    expect((await owner.get("/shares")).data.shares.find((s: { id: number }) => s.id === shareId).pausedAt).toBeNull();
  });

  it("leaves paused links out of the ending soon count", async () => {
    const ctx = await setupOwner(fake);
    const s = await ctx.owner.post("/shares", { bucket: ctx.bucketId, target: "", kind: "link", role: "viewer", endsAt: Date.now() + 2 * DAY });
    expect((await ctx.owner.get("/state")).data.nav.endingSoon).toBe(1);
    await ctx.owner.patch(`/shares/${s.data.share.id}`, { paused: true });
    expect((await ctx.owner.get("/state")).data.nav.endingSoon).toBe(0);
    await ctx.owner.patch(`/shares/${s.data.share.id}`, { paused: false });
    expect((await ctx.owner.get("/state")).data.nav.endingSoon).toBe(1);
  });
});
