import { describe, expect, it, beforeEach } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { officePages } from "@/lib/content";
import { getDb } from "@/lib/db";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});
const DAY = 86400_000;

describe("api tokens", () => {
  it("limit a script to one folder and role", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Backups/old.tar", "x");
    fake.put("family-drive", "Private/tax.pdf", "y");
    await scan(owner, bucketId);
    const t = await owner.post("/tokens", { name: "backup-script", role: "uploader", bucket: bucketId, prefix: "Backups" });
    expect(t.data.token).toMatch(/^drey_/);
    const script = new Client({ authorization: `Bearer ${t.data.token}`, origin: "" });
    expect((await script.get(`/list?bucket=${bucketId}&prefix=Backups/`)).status).toBe(200);
    expect((await script.get(`/list?bucket=${bucketId}&prefix=Private/`)).status).toBe(403);
    const up = await script.post("/uploads/start", { bucket: bucketId, prefix: "Backups/", path: "new.tar", size: 3 });
    expect(up.status).toBe(200);
    fake.put("family-drive", "Backups/new.tar", "abc");
    await script.post(`/uploads/${up.data.id}/complete`, {});
    const obj = getDb().prepare("select uploaded_by, uploaded_via from objects where key = 'Backups/new.tar'").get();
    expect(obj).toEqual({ uploaded_by: "backup-script", uploaded_via: "api token" });
    expect((await script.post("/files/delete", { bucket: bucketId, keys: ["Backups/old.tar"] })).status).toBe(403);
    const list = await owner.get("/tokens");
    await owner.del(`/tokens/${list.data.tokens[0].id}`);
    expect((await script.get(`/list?bucket=${bucketId}&prefix=Backups/`)).status).toBe(401);
  });
});

describe("share rules", () => {
  it("keeps Uploader for folders and can turn off link downloads", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Wedding/a.jpg", "a");
    await scan(owner, bucketId);
    const file = await owner.post("/shares", { bucket: bucketId, target: "Wedding/a.jpg", kind: "user", email: "x@example.com", role: "uploader", endsAt: Date.now() + DAY });
    expect(file.status).toBe(400);
    const link = await owner.post("/shares", { bucket: bucketId, target: "Wedding/", kind: "link", role: "viewer", endsAt: Date.now() + DAY, allowDownload: false });
    const token = link.data.url.split("/l/")[1];
    const visitor = new Client({ "x-drey-link": token });
    const info = await visitor.get(`/links/${token}`);
    expect(info.data.allowDownload).toBe(false);
    const obj = await visitor.get(`/object?bucket=${bucketId}&key=Wedding/a.jpg`);
    expect(obj.data.viewUrl).toBeTruthy();
    expect(obj.data.downloadUrl).toBeNull();
    expect((await visitor.post("/files/download-list", { bucket: bucketId, keys: ["Wedding/"] })).status).toBe(404);
    const acts = await owner.get("/activity?action=link.");
    expect(acts.data.items[0]).toMatchObject({ action: "link.open", source: "link" });
  });

  it("resends invites that weren't accepted", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Wedding/a.jpg", "a");
    await scan(owner, bucketId);
    const s = await owner.post("/shares", { bucket: bucketId, target: "Wedding/", kind: "user", email: "new@example.com", role: "viewer", endsAt: Date.now() + DAY });
    const first = s.data.url.split("/invite/")[1];
    const again = await owner.post(`/shares/${s.data.share.id}/resend`);
    const second = again.data.url.split("/invite/")[1];
    expect(second).not.toBe(first);
    const old = (await new Client().get(`/invites/${first}`)).data;
    expect(old).toEqual({ state: "replaced" });
    expect((await new Client().get(`/invites/${second}`)).data.state).toBe("ok");
  });
});

describe("recently deleted", () => {
  it("says who deleted, lists older versions and keeps both on restore", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Haldi/a.jpg", "first");
    fake.put("family-drive", "Haldi/b.jpg", "bee");
    await scan(owner, bucketId);
    fake.put("family-drive", "Haldi/a.jpg", "second");
    await owner.post("/files/delete", { bucket: bucketId, keys: ["Haldi/b.jpg"] });
    const r = await owner.get(`/deleted?bucket=${bucketId}`);
    const deleted = r.data.items.find((i: { type: string }) => i.type === "deleted");
    const version = r.data.items.find((i: { type: string }) => i.type === "version");
    expect(deleted).toMatchObject({ key: "Haldi/b.jpg", deletedBy: "Ritika Sen" });
    expect(version).toMatchObject({ key: "Haldi/a.jpg", size: 5 });
    const restored = await owner.post("/deleted/restore", { bucket: bucketId, items: [deleted, version] });
    expect(restored.data.restored).toEqual(["Haldi/b.jpg", "Haldi/a (1).jpg"]);
    expect(fake.current("family-drive", "Haldi/a (1).jpg")!.body.toString()).toBe("first");
    expect(fake.current("family-drive", "Haldi/a.jpg")!.body.toString()).toBe("second");
  });
});

describe("activity and scans", () => {
  it("logs changes found outside Drey and exports CSV", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "a.txt");
    await scan(owner, bucketId);
    fake.put("family-drive", "b.txt");
    fake.put("family-drive", "c.txt");
    await scan(owner, bucketId);
    const acts = await owner.get("/activity");
    expect(acts.data.items[0]).toMatchObject({ action: "scan.found", actor: "Worker", source: "worker" });
    expect(JSON.parse(acts.data.items[0].detail)).toEqual({ added: 2, removed: 0 });
    const csv = await owner.call("GET", "/activity.csv");
    expect(csv.status).toBe(200);
  });

  it("won't require a passkey before the owner has one", async () => {
    const { owner } = await setupOwner(fake);
    expect((await owner.patch("/settings", { passkeys: { owner: true } })).status).toBe(400);
    expect((await owner.patch("/settings", { timeZone: "Asia/Kolkata", sessionDays: 7 })).data.settings).toMatchObject({ timeZone: "Asia/Kolkata", sessionDays: 7 });
    expect((await owner.patch("/settings", { timeZone: "Mars/Olympus" })).status).toBe(400);
  });
});

describe("search inside office files", () => {
  it("reads text from Word and slides", () => {
    const docx = zipSync({ "word/document.xml": strToU8("<w:document><w:p><w:r><w:t>Venue &amp; contract</w:t></w:r></w:p></w:document>") });
    expect(officePages(docx, "docx")[0]).toContain("Venue & contract");
    const pptx = zipSync({
      "ppt/slides/slide2.xml": strToU8("<p:sld><a:p><a:t>Second</a:t></a:p></p:sld>"),
      "ppt/slides/slide1.xml": strToU8("<p:sld><a:p><a:t>First</a:t></a:p></p:sld>"),
    });
    expect(officePages(pptx, "pptx").map((p) => p.trim())).toEqual(["First", "Second"]);
  });
});
