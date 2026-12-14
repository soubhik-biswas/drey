import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { setS3Factory } from "@/lib/s3";
import { FILE_GONE, FOLDER_GONE, NO_FOLDER, NO_TARGET } from "@/lib/share-target";

const DAY = 86400_000;
let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

const invite = (bucketId: number, target: string) => ({ bucket: bucketId, target, kind: "user", email: "meera@example.com", role: "viewer", endsAt: Date.now() + 7 * DAY });
const folderRows = (bucketId: number) => (getDb().prepare("select prefix from folders where bucket_id = ? order by prefix").all(bucketId) as { prefix: string }[]).map((r) => r.prefix);
const shareCount = () => (getDb().prepare("select count(*) as n from shares").get() as { n: number }).n;

describe("inviting someone to a folder", () => {
  it("takes the folder with or without its closing slash", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Photos/Wedding 2026/a.jpg", "a");
    await scan(owner, bucketId);
    const made = await owner.post("/shares", invite(bucketId, "Photos/Wedding 2026"));
    expect(made.status).toBe(200);
    expect(made.data.share).toMatchObject({ target: "Photos/Wedding 2026/", targetType: "folder" });
    const again = await owner.post("/shares", { ...invite(bucketId, "/Photos/"), email: "dev@example.com" });
    expect(again.data.share).toMatchObject({ target: "Photos/", targetType: "folder" });
  });

  it("finds a folder that is in the storage but that Drey has not recorded yet", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Old/a.jpg", "a");
    await scan(owner, bucketId);
    fake.put("family-drive", "Trip/Goa/beach.jpg", "b");
    expect(folderRows(bucketId)).toEqual(["Old/"]);
    const made = await owner.post("/shares", invite(bucketId, "Trip/Goa"));
    expect(made.status).toBe(200);
    expect(made.data.share).toMatchObject({ target: "Trip/Goa/", targetType: "folder" });
    expect(folderRows(bucketId)).toEqual(["Old/", "Trip/", "Trip/Goa/"]);
  });

  it("still shares one file by its path, recorded or not", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Papers/tax.pdf", "t");
    await scan(owner, bucketId);
    fake.put("family-drive", "Papers/lease.pdf", "l");
    const known = await owner.post("/shares", invite(bucketId, "Papers/tax.pdf"));
    expect(known.data.share).toMatchObject({ target: "Papers/tax.pdf", targetType: "file" });
    const fresh = await owner.post("/shares", { ...invite(bucketId, "Papers/lease.pdf"), email: "dev@example.com" });
    expect(fresh.status).toBe(200);
    expect(fresh.data.share).toMatchObject({ target: "Papers/lease.pdf", targetType: "file" });
  });

  it("says in plain words when the path is not in the storage, and records nothing", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Old/a.jpg", "a");
    await scan(owner, bucketId);
    const folder = await owner.post("/shares", invite(bucketId, "Nowhere/Else"));
    expect(folder.status).toBe(404);
    expect(folder.data.error.message).toBe(FOLDER_GONE);
    const file = await owner.post("/shares", invite(bucketId, "Nowhere/report.pdf"));
    expect(file.status).toBe(404);
    expect(file.data.error.message).toBe(FILE_GONE);
    expect(folderRows(bucketId)).toEqual(["Old/"]);
    expect(shareCount()).toBe(0);
  });

  it("says so when the storage cannot be reached, instead of saying the folder is gone", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Old/a.jpg", "a");
    await scan(owner, bucketId);
    setS3Factory(() => ({
      send: async () => {
        throw Object.assign(new Error("connect ETIMEDOUT"), { name: "TimeoutError" });
      },
      presign: async () => "",
    }));
    const r = await owner.post("/shares", invite(bucketId, "Trip/"));
    expect(r.status).toBe(502);
    expect(String(r.data.error.message)).toMatch(/couldn't reach your storage/);
    expect(String(r.data.error.message)).toMatch(/Try again\.$/);
    expect(shareCount()).toBe(0);
  });

  it("looks in the storage only for the owner", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Old/a.jpg", "a");
    await scan(owner, bucketId);
    fake.put("family-drive", "Trip/beach.jpg", "b");
    const stranger = new Client();
    const before = fake.calls.length;
    expect((await stranger.post("/shares", invite(bucketId, "Trip"))).status).toBe(401);
    expect(fake.calls.length).toBe(before);
    expect(folderRows(bucketId)).toEqual(["Old/"]);
  });
});

describe("a path typed with stray spaces", () => {
  const fileRows = (bucketId: number) => (getDb().prepare("select key from objects where bucket_id = ? order by key").all(bucketId) as { key: string }[]).map((r) => r.key);

  it("is never taken to mean everything", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Old/a.jpg", "a");
    await scan(owner, bucketId);
    for (const blank of [" ", "   ", " / ", "\t"]) {
      const r = await owner.post("/shares", invite(bucketId, blank));
      expect(r.status, JSON.stringify(blank)).toBe(400);
      expect(r.data.error.message).toBe(NO_TARGET);
    }
    expect(shareCount()).toBe(0);
    const everything = await owner.post("/shares", invite(bucketId, ""));
    expect(everything.data.share).toMatchObject({ target: "", targetType: "bucket" });
    const slashes = await owner.post("/shares", { ...invite(bucketId, "//"), email: "dev@example.com" });
    expect(slashes.data.share).toMatchObject({ target: "", targetType: "bucket" });
  });

  it("shares the name exactly as it is when a name really ends in a space", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Reports/q3.pdf", "plain");
    fake.put("family-drive", "Reports/q3.pdf ", "spaced");
    fake.put("family-drive", "Trip /a.jpg", "a");
    fake.put("family-drive", "Trip/b.jpg", "b");
    await scan(owner, bucketId);
    const spaced = await owner.post("/shares", invite(bucketId, "Reports/q3.pdf "));
    expect(spaced.data.share).toMatchObject({ target: "Reports/q3.pdf ", targetType: "file" });
    const plain = await owner.post("/shares", { ...invite(bucketId, "Reports/q3.pdf"), email: "dev@example.com" });
    expect(plain.data.share).toMatchObject({ target: "Reports/q3.pdf", targetType: "file" });
    const folder = await owner.post("/shares", { ...invite(bucketId, "Trip "), email: "isha@example.com" });
    expect(folder.data.share).toMatchObject({ target: "Trip /", targetType: "folder" });
  });

  it("finds a name that ends in a space even when Drey has only recorded its neighbour", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Reports/q3.pdf", "plain");
    await scan(owner, bucketId);
    fake.put("family-drive", "Reports/q3.pdf ", "spaced");
    const spaced = await owner.post("/shares", invite(bucketId, "Reports/q3.pdf "));
    expect(spaced.data.share).toMatchObject({ target: "Reports/q3.pdf ", targetType: "file" });
  });

  it("falls back to the tidied path when nothing has the spaces", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Reports/q3.pdf", "plain");
    await scan(owner, bucketId);
    const file = await owner.post("/shares", invite(bucketId, " Reports/q3.pdf "));
    expect(file.data.share).toMatchObject({ target: "Reports/q3.pdf", targetType: "file" });
    const folder = await owner.post("/shares", { ...invite(bucketId, "  /Reports/  "), email: "dev@example.com" });
    expect(folder.data.share).toMatchObject({ target: "Reports/", targetType: "folder" });
    const gone = await owner.post("/shares", invite(bucketId, " Reports/q4.pdf "));
    expect(gone.status).toBe(404);
    expect(gone.data.error.message).toBe(FILE_GONE);
  });

  it("asks for one file by name instead of reading the whole folder around it", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Big/a.jpg", "a");
    await scan(owner, bucketId);
    fake.put("family-drive", "Big/unseen.jpg", "u");
    const before = fake.calls.length;
    const gone = await owner.post("/shares", invite(bucketId, "Big/nope.pdf"));
    expect(gone.status).toBe(404);
    expect(gone.data.error.message).toBe(FILE_GONE);
    expect(fake.calls.slice(before)).toEqual(["HeadObject", "ListObjectsV2"]);
    expect(fileRows(bucketId)).toEqual(["Big/a.jpg"]);
    const fresh = await owner.post("/shares", invite(bucketId, "Big/unseen.jpg"));
    expect(fresh.data.share).toMatchObject({ target: "Big/unseen.jpg", targetType: "file" });
    expect(fileRows(bucketId)).toEqual(["Big/a.jpg", "Big/unseen.jpg"]);
  });
});

describe("the folder Drey keeps for itself", () => {
  it("cannot be shared or asked for, and is not looked for in the storage", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Old/a.jpg", "a");
    fake.put("family-drive", ".drey/notes/x.json", "{}");
    await scan(owner, bucketId);
    const before = fake.calls.length;
    for (const target of [".drey", ".drey/", ".drey/notes/", ".drey/notes/x.json", "/.drey/notes"]) {
      const r = await owner.post("/shares", invite(bucketId, target));
      expect(r.status, target).toBe(400);
    }
    const ask = await owner.post("/file-requests", { bucket: bucketId, target: ".drey/notes", title: "Send photos", endsAt: Date.now() + DAY });
    expect(ask.status).toBe(400);
    expect(fake.calls.length).toBe(before);
    expect((await owner.post("/shares", invite(bucketId, " .drey/notes "))).status).toBe(400);
    expect(folderRows(bucketId)).toEqual(["Old/"]);
    expect(shareCount()).toBe(0);
  });
});

describe("sharing a folder with a group", () => {
  it("takes a path without its slash, finds an unrecorded folder and refuses one that is not there", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Wedding/a.jpg", "a");
    await scan(owner, bucketId);
    fake.put("family-drive", "Holiday/b.jpg", "b");
    const groupId = (await owner.post("/groups", { name: "Family" })).data.group.id;
    const ends = Date.now() + 30 * DAY;
    const noSlash = await owner.post(`/groups/${groupId}/shares`, { bucket: bucketId, target: "Wedding", role: "viewer", endsAt: ends });
    expect(noSlash.status).toBe(200);
    expect(noSlash.data.share).toMatchObject({ target: "Wedding/", targetType: "folder" });
    const fresh = await owner.post(`/groups/${groupId}/shares`, { bucket: bucketId, target: "Holiday", role: "viewer", endsAt: ends });
    expect(fresh.status).toBe(200);
    expect(folderRows(bucketId)).toContain("Holiday/");
    const gone = await owner.post(`/groups/${groupId}/shares`, { bucket: bucketId, target: "Nowhere", role: "viewer", endsAt: ends });
    expect(gone.status).toBe(404);
    expect(gone.data.error.message).toBe(FOLDER_GONE);
    expect(folderRows(bucketId)).not.toContain("Nowhere/");
  });
});

describe("asking for files in a folder", () => {
  it("finds an unrecorded folder and refuses one that is not there", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Old/a.jpg", "a");
    await scan(owner, bucketId);
    fake.put("family-drive", "Inbox/first.txt", "x");
    const made = await owner.post("/file-requests", { bucket: bucketId, target: "Inbox", title: "Send photos", endsAt: Date.now() + DAY });
    expect(made.status).toBe(200);
    expect(folderRows(bucketId)).toContain("Inbox/");
    const gone = await owner.post("/file-requests", { bucket: bucketId, target: "Nowhere.d", title: "Send photos", endsAt: Date.now() + DAY });
    expect(gone.status).toBe(404);
    expect(gone.data.error.message).toBe(FOLDER_GONE);
    expect(folderRows(bucketId)).not.toContain("Nowhere.d/");
  });

  it("does not take a blank path to mean the whole storage", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Inbox/first.txt", "x");
    await scan(owner, bucketId);
    const blank = await owner.post("/file-requests", { bucket: bucketId, target: " ", title: "Send photos", endsAt: Date.now() + DAY });
    expect(blank.status).toBe(400);
    expect(blank.data.error.message).toBe(NO_FOLDER);
    expect((getDb().prepare("select count(*) as n from file_requests").get() as { n: number }).n).toBe(0);
    const spaced = await owner.post("/file-requests", { bucket: bucketId, target: " Inbox ", title: "Send photos", endsAt: Date.now() + DAY });
    expect(spaced.status).toBe(200);
    expect(spaced.data.request.target).toBe("Inbox/");
  });
});

describe("words people see when sharing", () => {
  it("never mention the index", () => {
    const root = path.resolve(__dirname, "..");
    const files = [
      "src/lib/share-target.ts",
      "src/lib/shares.ts",
      "src/lib/groups.ts",
      "src/lib/file-requests.ts",
      "src/lib/albums.ts",
      "src/app/(app)/(owner)/people/page.tsx",
      "src/components/admin/GroupsSection.tsx",
      "src/components/sharing/FolderChoice.tsx",
    ];
    for (const f of files) {
      const text = fs.readFileSync(path.join(root, f), "utf8");
      const spoken = [...text.matchAll(/(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1/g)].map((m) => m[2]).filter((s) => /\s/.test(s) && !s.startsWith("select ") && !s.startsWith("insert ") && !s.startsWith("update ") && !s.startsWith("delete "));
      expect(spoken.filter((s) => /\bindex/i.test(s)), f).toEqual([]);
    }
  });
});
