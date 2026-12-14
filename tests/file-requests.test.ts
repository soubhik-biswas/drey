import { beforeEach, describe, expect, it } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { DEFAULT_FILE_LIMIT, DEFAULT_TOTAL_LIMIT, FILE_LIMITS, TOTAL_LIMITS } from "@/client/request-limits";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

const DAY = 86400_000;
const MB = 1024 ** 2;

async function withRequest(extra: Record<string, unknown> = {}) {
  const { owner, bucketId } = await setupOwner(fake);
  fake.put("family-drive", "Wedding 2026/haldi-01.jpg", "jpg");
  fake.put("family-drive", "Wedding 2026/private-note.txt", "secret");
  await scan(owner, bucketId);
  const made = await owner.post("/file-requests", {
    bucket: bucketId,
    target: "Wedding 2026/",
    title: "Send your photos from the reception",
    message: "Full size if you can.",
    endsAt: Date.now() + 14 * DAY,
    ...extra,
  });
  expect(made.status).toBe(200);
  const token = new URL(made.data.url).pathname.split("/").pop()!;
  return { owner, bucketId, token, request: made.data.request };
}

async function send(c: Client, token: string, name: string, size: number) {
  const start = await c.post(`/requests/${token}/uploads/start`, { path: name, size });
  if (start.status !== 200) return { start, done: null };
  const key = decodeURIComponent(new URL(start.data.url).pathname.split("/").slice(2).join("/"));
  fake.put("family-drive", key, "x".repeat(size));
  const done = await c.post(`/requests/${token}/uploads/${start.data.id}/complete`, {});
  return { start, done, key };
}

describe("file requests", () => {
  it("lets a stranger upload into the folder without seeing what is in it", async () => {
    const { owner, bucketId, token } = await withRequest();
    const guest = new Client();
    const info = await guest.get(`/requests/${token}`);
    expect(info.data).toMatchObject({ state: "ok", title: "Send your photos from the reception", ownerName: "Ritika Sen", askName: true, unlocked: true });
    expect(JSON.stringify(info.data)).not.toContain("haldi");
    expect(JSON.stringify(info.data)).not.toContain("Wedding 2026");

    expect((await guest.post(`/requests/${token}/uploads/start`, { path: "a.jpg", size: 3 })).status).toBe(401);
    expect((await guest.post(`/requests/${token}/visit`, {})).data.error.code).toBe("name_required");
    expect((await guest.post(`/requests/${token}/visit`, { name: "Neha" })).status).toBe(200);

    expect((await guest.get(`/list?bucket=${bucketId}&prefix=Wedding 2026/`)).status).toBe(401);
    expect((await guest.get(`/download?bucket=${bucketId}&key=Wedding 2026/private-note.txt`)).status).toBe(401);
    expect((await guest.get(`/search?q=haldi`)).status).not.toBe(200);

    const { start, done, key } = await send(guest, token, "haldi-01.jpg", 4);
    expect(start.data.key).toBe("haldi-01.jpg");
    expect(key).toBe("Wedding 2026/haldi-01 (1).jpg");
    expect(done!.status).toBe(200);
    expect(fake.current("family-drive", "Wedding 2026/haldi-01.jpg")!.body.toString()).toBe("jpg");

    const finished = await guest.post(`/requests/${token}/finish`);
    expect(finished.data).toMatchObject({ files: 1, bytes: 4 });
    const list = await owner.get("/file-requests");
    expect(list.data.requests[0]).toMatchObject({ files: 1, bytes: 4, status: "open" });
    const actions = (await owner.get("/activity")).data.items.map((i: { action: string; actor: string }) => `${i.actor}:${i.action}`);
    expect(actions).toContain("Neha:request.upload");
    expect(actions).toContain("Neha:request.received");
    const row = getDb().prepare("select uploaded_by, uploaded_via from objects where key = ?").get(key!) as { uploaded_by: string; uploaded_via: string };
    expect(row).toEqual({ uploaded_by: "Neha", uploaded_via: "file request" });
  });

  it("puts each person's files in a folder named after them", async () => {
    const { token } = await withRequest({ perPersonFolder: true });
    const guest = new Client();
    await guest.post(`/requests/${token}/visit`, { name: "Neha / Kar" });
    const { key } = await send(guest, token, "Reception/IMG_1.jpg", 2);
    expect(key).toBe("Wedding 2026/Neha Kar/Reception/IMG_1.jpg");
  });

  it("refuses files over the size limit, before and after the upload", async () => {
    const { token } = await withRequest({ maxFileBytes: 2 * MB });
    const guest = new Client();
    await guest.post(`/requests/${token}/visit`, { name: "Neha" });
    const big = await guest.post(`/requests/${token}/uploads/start`, { path: "big.mov", size: 3 * MB });
    expect(big.status).toBe(413);
    expect(big.data.error.code).toBe("too_large");

    const start = await guest.post(`/requests/${token}/uploads/start`, { path: "liar.mov", size: 10 });
    fake.put("family-drive", "Wedding 2026/liar.mov", "x".repeat(3 * MB));
    const done = await guest.post(`/requests/${token}/uploads/${start.data.id}/complete`, {});
    expect(done.status).toBe(413);
    expect(fake.current("family-drive", "Wedding 2026/liar.mov")).toBeNull();
  });

  it("refuses ended, stopped and paused requests", async () => {
    const { owner, token, request } = await withRequest();
    const guest = new Client();
    await guest.post(`/requests/${token}/visit`, { name: "Neha" });

    expect((await owner.patch(`/file-requests/${request.id}`, { paused: true })).data.request.status).toBe("paused");
    expect((await guest.get(`/requests/${token}`)).data.state).toBe("paused");
    expect((await guest.post(`/requests/${token}/uploads/start`, { path: "a.jpg", size: 1 })).status).toBe(403);
    await owner.patch(`/file-requests/${request.id}`, { paused: false });
    expect((await guest.post(`/requests/${token}/uploads/start`, { path: "a.jpg", size: 1 })).status).toBe(200);

    getDb().prepare("update file_requests set ends_at = ? where id = ?").run(Date.now() - 1000, request.id);
    expect((await guest.get(`/requests/${token}`)).data.state).toBe("ended");
    expect((await guest.post(`/requests/${token}/uploads/start`, { path: "b.jpg", size: 1 })).status).toBe(410);
    expect((await guest.post(`/requests/${token}/visit`, { name: "Late" })).status).toBe(410);

    const extended = await owner.patch(`/file-requests/${request.id}`, { endsAt: Date.now() + 3 * DAY });
    expect(extended.data.request.status).toBe("ending");
    expect((await owner.del(`/file-requests/${request.id}`)).status).toBe(200);
    expect((await guest.get(`/requests/${token}`)).data.state).toBe("stopped");
    expect((await guest.post(`/requests/${token}/uploads/start`, { path: "c.jpg", size: 1 })).status).toBe(410);
    expect((await owner.patch(`/file-requests/${request.id}`, { endsAt: Date.now() + 3 * DAY })).status).toBe(400);
  });

  it("keeps a file that was already sent when the request closes mid-upload", async () => {
    const { owner, token, request } = await withRequest();
    const guest = new Client();
    await guest.post(`/requests/${token}/visit`, { name: "Neha" });
    const start = await guest.post(`/requests/${token}/uploads/start`, { path: "late.jpg", size: 3 });
    fake.put("family-drive", "Wedding 2026/late.jpg", "abc");
    await owner.del(`/file-requests/${request.id}`);
    const done = await guest.post(`/requests/${token}/uploads/${start.data.id}/complete`, {});
    expect(done.status).toBe(200);
    expect(done.data).toEqual({ size: 3 });
    expect((await owner.get("/file-requests")).data.requests[0]).toMatchObject({ files: 1, status: "stopped" });
    expect((await guest.post(`/requests/${token}/uploads/start`, { path: "more.jpg", size: 1 })).status).toBe(410);
  });

  it("asks for the password before taking any files", async () => {
    const { token } = await withRequest({ password: "acorn-party" });
    const guest = new Client();
    const info = await guest.get(`/requests/${token}`);
    expect(info.data).toMatchObject({ needsPassword: true, unlocked: false, message: null });
    expect((await guest.post(`/requests/${token}/visit`, { name: "Neha" })).status).toBe(401);
    expect((await guest.post(`/requests/${token}/unlock`, { password: "wrong" })).status).toBe(401);
    expect((await guest.post(`/requests/${token}/unlock`, { password: "acorn-party" })).status).toBe(200);
    expect((await guest.get(`/requests/${token}`)).data).toMatchObject({ unlocked: true, message: "Full size if you can." });
    expect((await guest.post(`/requests/${token}/visit`, { name: "Neha" })).status).toBe(200);
  });

  it("keeps uploads tied to the person who started them", async () => {
    const { token } = await withRequest();
    const a = new Client();
    const b = new Client();
    await a.post(`/requests/${token}/visit`, { name: "Neha" });
    await b.post(`/requests/${token}/visit`, { name: "Arjun" });
    const start = await a.post(`/requests/${token}/uploads/start`, { path: "a.jpg", size: 1 });
    expect((await b.post(`/requests/${token}/uploads/${start.data.id}/complete`, {})).status).toBe(404);
    expect((await new Client().post(`/uploads/${start.data.id}/complete`, {})).status).toBe(404);
  });

  it("lets only the owner make and manage requests, for folders only", async () => {
    const { owner, bucketId, request } = await withRequest();
    const stranger = new Client();
    expect((await stranger.get("/file-requests")).status).toBe(401);
    expect((await stranger.post("/file-requests", { bucket: bucketId, target: "", endsAt: Date.now() + DAY })).status).toBe(401);
    expect((await stranger.del(`/file-requests/${request.id}`)).status).toBe(401);
    expect((await owner.post("/file-requests", { bucket: bucketId, target: "Nope/", endsAt: Date.now() + DAY })).status).toBe(404);
    expect((await owner.post("/file-requests", { bucket: bucketId, target: "", endsAt: Date.now() - DAY })).status).toBe(400);
    expect((await owner.post("/file-requests", { bucket: bucketId, target: "", endsAt: Date.now() + DAY, maxFileBytes: 5 })).status).toBe(400);
    const root = await owner.post("/file-requests", { bucket: bucketId, target: "", endsAt: Date.now() + DAY });
    expect(root.data.request).toMatchObject({ targetName: "family-drive", title: "Send files to family-drive", status: "ending" });
  });

  it("caps a new request at 5 GB a file and 50 GB in all unless the owner chooses otherwise", async () => {
    const { owner, bucketId, request } = await withRequest();
    expect(DEFAULT_FILE_LIMIT).toBe(5 * 1024 ** 3);
    expect(DEFAULT_TOTAL_LIMIT).toBe(50 * 1024 ** 3);
    expect(FILE_LIMITS.map(([v]) => v)).toContain(DEFAULT_FILE_LIMIT);
    expect(TOTAL_LIMITS.map(([v]) => v)).toContain(DEFAULT_TOTAL_LIMIT);
    expect(request).toMatchObject({ maxFileBytes: DEFAULT_FILE_LIMIT, maxTotalBytes: DEFAULT_TOTAL_LIMIT, hasPassword: false });

    const base = { bucket: bucketId, target: "Wedding 2026/", endsAt: Date.now() + DAY };
    const open = await owner.post("/file-requests", { ...base, maxFileBytes: null, maxTotalBytes: null });
    expect(open.data.request).toMatchObject({ maxFileBytes: null, maxTotalBytes: null });
    const small = await owner.post("/file-requests", { ...base, maxFileBytes: 2 * MB });
    expect(small.data.request).toMatchObject({ maxFileBytes: 2 * MB, maxTotalBytes: DEFAULT_TOTAL_LIMIT });
    const tight = await owner.post("/file-requests", { ...base, maxTotalBytes: 3 * MB });
    expect(tight.data.request).toMatchObject({ maxFileBytes: 3 * MB, maxTotalBytes: 3 * MB });
    const huge = await owner.post("/file-requests", { ...base, maxFileBytes: 100 * 1024 ** 3 });
    expect(huge.data.request).toMatchObject({ maxFileBytes: 100 * 1024 ** 3, maxTotalBytes: 100 * 1024 ** 3 });

    const guest = new Client();
    await guest.post(`/requests/${new URL(small.data.url).pathname.split("/").pop()}/visit`, { name: "Neha" });
    const over = await guest.post(`/requests/${new URL(small.data.url).pathname.split("/").pop()}/uploads/start`, { path: "big.mov", size: 3 * MB });
    expect(over.data.error.code).toBe("too_large");
  });

  it("tells the owner once when someone sends files, whoever is signed in", async () => {
    const { owner, token } = await withRequest();
    const neha = new Client();
    await neha.post(`/requests/${token}/visit`, { name: "Neha" });
    await send(neha, token, "one.jpg", 3);
    await send(neha, token, "two.jpg", 3);
    await neha.post(`/requests/${token}/finish`);

    const first = await owner.get("/notifications");
    expect(first.data.unread).toBe(1);
    expect(first.data.notifications).toHaveLength(1);
    expect(first.data.notifications[0]).toMatchObject({
      type: "upload",
      actor: "Neha",
      count: 2,
      lastName: "two.jpg",
      targetName: "Wedding 2026",
      fileRequestTitle: "Send your photos from the reception",
      readAt: null,
    });
    const visitId = (getDb().prepare("select id from file_request_visits").get() as { id: string }).id;
    expect(JSON.stringify(first.data.notifications)).not.toContain(visitId);

    await owner.post(`/requests/${token}/visit`, { name: "Ritika" });
    await send(owner, token, "mine.jpg", 3);
    const second = await owner.get("/notifications");
    expect(second.data.unread).toBe(2);
    expect(second.data.notifications[0]).toMatchObject({ type: "upload", actor: "Ritika", count: 1, lastName: "mine.jpg" });
  });

  it("keeps request notices out of a folder the owner muted", async () => {
    const { owner, bucketId, token } = await withRequest();
    expect((await owner.post("/notifications/folders", { bucket: bucketId, folder: "Wedding 2026", mode: "mute" })).status).toBe(200);
    const neha = new Client();
    await neha.post(`/requests/${token}/visit`, { name: "Neha" });
    await send(neha, token, "one.jpg", 3);
    expect((await owner.get("/notifications")).data.unread).toBe(0);
  });
});
