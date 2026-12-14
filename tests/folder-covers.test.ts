import { beforeEach, describe, expect, it } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { MIGRATIONS, getDb } from "@/lib/db";
import { COVER_FOLDERS_MAX } from "@/lib/folder-covers";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

type Card = { key: string; covers: string[]; kinds: string[] };

async function cards(client: Client, bucketId: number, prefix = "") {
  const r = await client.get(`/list?bucket=${bucketId}&prefix=${encodeURIComponent(prefix)}`);
  expect(r.status).toBe(200);
  return (r.data as { folders: Card[] }).folders;
}

const card = async (client: Client, bucketId: number, key: string, prefix = "") => (await cards(client, bucketId, prefix)).find((f) => f.key === key);

function ready(key: string, taken: number) {
  getDb().prepare("update objects set thumb = ?, taken_at = ? where key = ?").run(`t-${taken}`, taken, key);
}

describe("what a folder card shows", () => {
  it("lists the newest photos with a preview, from any depth, and no more than six", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    for (let i = 1; i <= 8; i++) fake.put("family-drive", `Goa/${i <= 4 ? "" : "Day 2/"}p${i}.jpg`, "x");
    fake.put("family-drive", "Goa/notes.txt", "x");
    await scan(owner, bucketId);
    for (let i = 1; i <= 8; i++) ready(`Goa/${i <= 4 ? "" : "Day 2/"}p${i}.jpg`, Date.UTC(2026, 9, i));
    getDb().prepare("update objects set thumb = 'fail' where key = ?").run("Goa/Day 2/p8.jpg");
    const goa = await card(owner, bucketId, "Goa/");
    expect(goa?.covers).toEqual(["Goa/Day 2/p7.jpg", "Goa/Day 2/p6.jpg", "Goa/Day 2/p5.jpg", "Goa/p4.jpg", "Goa/p3.jpg", "Goa/p2.jpg"]);
    expect(goa?.kinds).toEqual([]);
  });

  it("names the kinds of file inside, most common first, when nothing has a preview", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    for (const name of ["a.pdf", "b.pdf", "c.pdf", "d.mp3", "e.mp3", "f.zip", "g.txt", "h.docx", "sub/i.pdf"]) fake.put("family-drive", `Papers/${name}`, "x");
    fake.put("family-drive", "Empty/", "");
    await scan(owner, bucketId);
    const papers = await card(owner, bucketId, "Papers/");
    expect(papers?.covers).toEqual([]);
    expect(papers?.kinds).toEqual(["pdf", "audio", "archive", "document"]);
    expect(await card(owner, bucketId, "Empty/")).toMatchObject({ covers: [], kinds: [] });
  });

  it("stops looking inside after two hundred folders, so a very long listing stays quick", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    for (let i = 0; i < COVER_FOLDERS_MAX + 2; i++) fake.put("family-drive", `f${String(i).padStart(3, "0")}/a.pdf`, "x");
    await scan(owner, bucketId);
    const all = await cards(owner, bucketId);
    expect(all.length).toBe(COVER_FOLDERS_MAX + 2);
    expect(all[COVER_FOLDERS_MAX - 1].kinds).toEqual(["pdf"]);
    expect(all[COVER_FOLDERS_MAX]).toMatchObject({ covers: [], kinds: [] });
  });

  it("uses the preview index, so a folder full of other files costs nothing extra", () => {
    const plan = getDb()
      .prepare("explain query plan select key from objects indexed by objects_ready_thumb where bucket_id = ? and key >= ? and key < ? and thumb not in ('fail', 'none') order by key desc limit 200")
      .all(1, "a/", "a0") as { detail: string }[];
    expect(plan.map((p) => p.detail).join(" ")).toMatch(/USING (COVERING )?INDEX objects_ready_thumb \(bucket_id=\? AND key>\? AND key<\?\)/);
    expect(plan.map((p) => p.detail).join(" ")).not.toMatch(/TEMP B-TREE/);
  });
});

describe("what a guest's folder cards show", () => {
  async function guestOn(owner: Client, bucketId: number, target: string, email = "ananya@example.com") {
    const s = await owner.post("/shares", { bucket: bucketId, target, kind: "user", email, role: "viewer", endsAt: Date.now() + 10 * 86_400_000 });
    expect(s.status).toBe(200);
    const guest = new Client();
    expect((await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Ananya Kar", password: "long-enough-pass" })).status).toBe(200);
    return guest;
  }

  async function seeded() {
    const ctx = await setupOwner(fake);
    for (const key of ["Shared/Goa/p1.jpg", "Shared/Goa/Day 2/p2.jpg", "Shared/Papers/a.pdf", "Shared/Papers/b.mp3", "Private/passport.jpg", "Private/Scans/id.jpg", "Private/Bank/statement.pdf"]) fake.put("family-drive", key, "x");
    await scan(ctx.owner, ctx.bucketId);
    ["Shared/Goa/p1.jpg", "Shared/Goa/Day 2/p2.jpg", "Private/passport.jpg", "Private/Scans/id.jpg"].forEach((key, i) => ready(key, Date.UTC(2026, 9, i + 1)));
    return ctx;
  }

  it("has the same covers and kinds as the owner sees, for the folders shared with them", async () => {
    const { owner, bucketId } = await seeded();
    const guest = await guestOn(owner, bucketId, "Shared/");
    const mine = await cards(guest, bucketId, "Shared/");
    expect(mine.map((f) => f.key)).toEqual(["Shared/Goa/", "Shared/Papers/"]);
    expect(mine[0]).toMatchObject({ covers: ["Shared/Goa/Day 2/p2.jpg", "Shared/Goa/p1.jpg"], kinds: [] });
    expect(mine[1]).toMatchObject({ covers: [], kinds: ["audio", "pdf"] });
    expect(mine).toEqual(await cards(owner, bucketId, "Shared/"));
  });

  it("never carries a picture or a kind from a folder that is not shared with them", async () => {
    const { owner, bucketId } = await seeded();
    const guest = await guestOn(owner, bucketId, "Shared/");
    for (const prefix of ["", "Private/", "Private/Scans/"]) {
      const r = await guest.get(`/list?bucket=${bucketId}&prefix=${encodeURIComponent(prefix)}`);
      expect(r.status, prefix).toBe(403);
      expect(JSON.stringify(r.data)).not.toMatch(/passport|Scans|Bank|covers|kinds/);
    }
    const seen = JSON.stringify(await cards(guest, bucketId, "Shared/"));
    expect(seen).not.toMatch(/Private|passport|statement/);
  });

  it("shows no folder cards to someone invited to a single file", async () => {
    const { owner, bucketId } = await seeded();
    const guest = await guestOn(owner, bucketId, "Shared/Goa/p1.jpg");
    for (const prefix of ["", "Shared/", "Shared/Goa/"]) expect((await guest.get(`/list?bucket=${bucketId}&prefix=${encodeURIComponent(prefix)}`)).status, prefix).toBe(403);
    expect((await new Client().get(`/list?bucket=${bucketId}&prefix=Shared%2F`)).status).toBe(401);
  });
});

describe("adding the preview index to a Drey that already has files", () => {
  it("only adds an index and leaves the files as they were", async () => {
    const added = MIGRATIONS.find((m) => m.includes("create index objects_ready_thumb")) ?? "";
    expect(added.trim()).toMatch(/^create index objects_ready_thumb on objects\([^;]*;$/);
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Trip/beach.jpg", "x");
    await scan(owner, bucketId);
    const d = getDb();
    const before = d.prepare("select * from objects order by key").all();
    d.exec("drop index objects_ready_thumb");
    d.exec(added);
    expect(d.prepare("select * from objects order by key").all()).toEqual(before);
  });
});
