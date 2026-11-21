import { describe, expect, it, beforeEach } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { closeDb, getDb, MIGRATIONS } from "@/lib/db";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});
const DAY = 86400_000;

async function withLink(extra: Record<string, unknown> = {}) {
  const ctx = await setupOwner(fake);
  fake.put("family-drive", "Wedding/a.jpg", "a");
  fake.put("family-drive", "Wedding/b.jpg", "b");
  fake.put("family-drive", "Private/tax.pdf", "c");
  await scan(ctx.owner, ctx.bucketId);
  const s = await ctx.owner.post("/shares", { bucket: ctx.bucketId, target: "Wedding/", kind: "link", role: "viewer", endsAt: Date.now() + DAY, ...extra });
  expect(s.status).toBe(200);
  const token = s.data.url.split("/l/")[1] as string;
  return { ...ctx, token, shareId: s.data.share.id as number };
}

async function statsOf(owner: Client, shareId: number) {
  const r = await owner.get("/shares?all=1");
  return r.data.shares.find((s: { id: number }) => s.id === shareId);
}

describe("link statistics", () => {
  it("starts new links at zero and leaves person shares without counts", async () => {
    const { owner, bucketId, shareId } = await withLink();
    const link = await statsOf(owner, shareId);
    expect(link).toMatchObject({ views: 0, downloads: 0, lastViewedAt: null });
    expect(link.statsSince).toBe(link.createdAt);
    const person = await owner.post("/shares", { bucket: bucketId, target: "Wedding/", kind: "user", email: "ananya@example.com", role: "viewer", endsAt: Date.now() + DAY });
    expect(person.data.share).toMatchObject({ views: null, downloads: null, lastViewedAt: null, statsSince: null });
  });

  it("counts one view per visit, not per request", async () => {
    const { owner, bucketId, token, shareId } = await withLink();
    const visitor = new Client({ "x-drey-link": token });
    await visitor.get(`/links/${token}`);
    await visitor.get(`/links/${token}`);
    await visitor.get(`/list?bucket=${bucketId}&prefix=Wedding/`);
    await visitor.get(`/object?bucket=${bucketId}&key=Wedding/a.jpg`);
    expect(await statsOf(owner, shareId)).toMatchObject({ views: 1 });
    expect((await statsOf(owner, shareId)).lastViewedAt).toBeGreaterThan(Date.now() - 60_000);

    const other = new Client({ "x-drey-link": token });
    await other.get(`/links/${token}`);
    expect((await statsOf(owner, shareId)).views).toBe(2);

    visitor.cookies.delete(`drey_visit_${shareId}`);
    await visitor.get(`/links/${token}`);
    expect((await statsOf(owner, shareId)).views).toBe(3);
  });

  it("counts a password link once it is unlocked", async () => {
    const { owner, token, shareId } = await withLink({ password: "mehendi" });
    const visitor = new Client({ "x-drey-link": token });
    await visitor.get(`/links/${token}`);
    expect((await visitor.post(`/links/${token}/unlock`, { password: "wrong" })).status).toBe(401);
    expect((await statsOf(owner, shareId)).views).toBe(0);
    expect((await visitor.post(`/links/${token}/unlock`, { password: "mehendi" })).status).toBe(200);
    expect((await visitor.get(`/links/${token}`)).data.unlocked).toBe(true);
    expect((await statsOf(owner, shareId)).views).toBe(1);
  });

  it("does not count the owner's own visits or downloads", async () => {
    const { owner, bucketId, token, shareId } = await withLink();
    owner.headers["x-drey-link"] = token;
    await owner.get(`/links/${token}`);
    await owner.get(`/list?bucket=${bucketId}&prefix=Wedding/`);
    await owner.post("/files/download-list", { bucket: bucketId, keys: ["Wedding/"] });
    delete owner.headers["x-drey-link"];
    await owner.get(`/links/${token}`);
    expect(await statsOf(owner, shareId)).toMatchObject({ views: 0, downloads: 0, lastUsedAt: null });
    const opened = await owner.get(`/activity`);
    expect(JSON.stringify(opened.data ?? {})).not.toContain("link.open");
  });

  it("counts each file or zip download through the link", async () => {
    const { owner, bucketId, token, shareId } = await withLink();
    const visitor = new Client({ "x-drey-link": token });
    await visitor.get(`/links/${token}`);

    const zip = await visitor.post("/files/download-list", { bucket: bucketId, keys: ["Wedding/"] });
    expect(zip.data.files).toHaveLength(2);
    expect((await statsOf(owner, shareId)).downloads).toBe(1);

    const one = await visitor.get(`/download?bucket=${bucketId}&key=${encodeURIComponent("Wedding/a.jpg")}`);
    expect(one.status).toBe(302);
    expect((await statsOf(owner, shareId)).downloads).toBe(2);

    const inline = await visitor.get(`/download?bucket=${bucketId}&key=${encodeURIComponent("Wedding/a.jpg")}&inline=1`);
    expect(inline.status).toBe(302);
    expect((await statsOf(owner, shareId)).downloads).toBe(2);

    expect((await visitor.post("/files/download-list", { bucket: bucketId, keys: ["Private/tax.pdf"] })).status).toBe(403);
    expect((await statsOf(owner, shareId)).downloads).toBe(2);
  });

  it("routes the viewer's download button through the counter", async () => {
    const { owner, bucketId, token, shareId } = await withLink();
    const visitor = new Client({ "x-drey-link": token });
    const obj = await visitor.get(`/object?bucket=${bucketId}&key=${encodeURIComponent("Wedding/a.jpg")}`);
    const url = new URL(obj.data.downloadUrl);
    expect(url.pathname).toBe("/api/v1/download");
    expect(url.searchParams.get("link")).toBe(token);
    expect((await statsOf(owner, shareId)).downloads).toBe(0);

    const follower = new Client();
    follower.cookies = visitor.cookies;
    const r = await follower.get(`/download?${url.searchParams}`);
    expect(r.status).toBe(302);
    expect((await statsOf(owner, shareId)).downloads).toBe(1);

    const ownerObj = await owner.get(`/object?bucket=${bucketId}&key=${encodeURIComponent("Wedding/a.jpg")}`);
    expect(new URL(ownerObj.data.downloadUrl).pathname).not.toBe("/api/v1/download");
  });

  it("does not count downloads when downloads are off or the link is locked", async () => {
    const off = await withLink({ allowDownload: false });
    const visitor = new Client({ "x-drey-link": off.token });
    expect((await visitor.post("/files/download-list", { bucket: off.bucketId, keys: ["Wedding/"] })).status).toBe(404);
    expect((await visitor.get(`/download?bucket=${off.bucketId}&key=${encodeURIComponent("Wedding/a.jpg")}`)).status).toBe(404);
    expect((await statsOf(off.owner, off.shareId)).downloads).toBe(0);

    const locked = await off.owner.post("/shares", { bucket: off.bucketId, target: "Wedding/", kind: "link", role: "viewer", endsAt: Date.now() + DAY, password: "pw" });
    const lockedToken = locked.data.url.split("/l/")[1];
    const stranger = new Client({ "x-drey-link": lockedToken });
    expect((await stranger.post("/files/download-list", { bucket: off.bucketId, keys: ["Wedding/"] })).status).toBe(401);
    expect((await statsOf(off.owner, locked.data.share.id)).downloads).toBe(0);
  });

  it("stops counting once a link is stopped and keeps the history", async () => {
    const { owner, token, shareId } = await withLink();
    const visitor = new Client({ "x-drey-link": token });
    await visitor.get(`/links/${token}`);
    await owner.del(`/shares/${shareId}`);
    const fresh = new Client({ "x-drey-link": token });
    expect((await fresh.get(`/links/${token}`)).data.state).toBe("stopped");
    expect(await statsOf(owner, shareId)).toMatchObject({ views: 1, status: "stopped" });
  });

  it("only lets the owner see the counts", async () => {
    const { token } = await withLink();
    const visitor = new Client({ "x-drey-link": token });
    expect((await visitor.get("/shares")).status).toBe(403);
    expect((await new Client().get("/shares")).status).toBe(401);
    const info = await visitor.get(`/links/${token}`);
    expect(info.data.views).toBeUndefined();
    expect(info.data.downloads).toBeUndefined();
  });

  it("dates counts for links made before counting began from the upgrade", async () => {
    const { owner, bucketId, shareId } = await withLink();
    const person = await owner.post("/shares", { bucket: bucketId, target: "Wedding/", kind: "user", email: "ananya@example.com", role: "viewer", endsAt: Date.now() + DAY });
    const d = getDb();
    d.prepare("update shares set created_at = ? where id = ?").run(Date.now() - 7 * DAY, shareId);
    for (const col of ["view_count", "download_count", "last_viewed_at", "stats_since"]) d.exec(`alter table shares drop column ${col}`);
    d.exec(MIGRATIONS[MIGRATIONS.findIndex((m) => m.includes("add column view_count"))]);
    closeDb();
    getDb();
    const link = await statsOf(owner, shareId);
    expect(link).toMatchObject({ views: 0, downloads: 0 });
    expect(link.statsSince).toBeGreaterThan(Date.now() - 60_000);
    expect(getDb().prepare("select stats_since from shares where id = ?").get(person.data.share.id)).toMatchObject({ stats_since: null });
  });
});
