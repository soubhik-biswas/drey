import { beforeEach, describe, expect, it } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { MIGRATIONS, getDb } from "@/lib/db";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

type Card = { key: string; covers: string[]; kinds: string[]; look: { color?: string; emoji?: string } };

async function cards(client: Client, bucketId: number, prefix = "") {
  const r = await client.get(`/list?bucket=${bucketId}&prefix=${encodeURIComponent(prefix)}`);
  expect(r.status).toBe(200);
  return (r.data as { folders: Card[] }).folders;
}

const card = async (client: Client, bucketId: number, key: string, prefix = "") => (await cards(client, bucketId, prefix)).find((f) => f.key === key);

async function viewerOf(owner: Client, bucketId: number, target: string, role = "viewer") {
  const s = await owner.post("/shares", { bucket: bucketId, target, kind: "user", email: "arnab@example.com", role, endsAt: Date.now() + 10 * 86_400_000 });
  expect(s.status).toBe(200);
  const guest = new Client();
  await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Arnab Banerjee", password: "long-enough-pass" });
  return guest;
}

describe("a folder's colour and emoji", () => {
  it("can be set, changed and cleared, and comes back with the listing", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Taxes/2026.pdf", "x");
    await scan(owner, bucketId);
    const set = await owner.post("/folders/look", { bucket: bucketId, key: "Taxes/", color: "manage", emoji: "🧾" });
    expect(set.status).toBe(200);
    expect(set.data.look).toEqual({ color: "manage", emoji: "🧾" });
    expect((await card(owner, bucketId, "Taxes/"))?.look).toEqual({ color: "manage", emoji: "🧾" });
    await owner.post("/folders/look", { bucket: bucketId, key: "Taxes/", color: "photos", emoji: null });
    expect((await card(owner, bucketId, "Taxes/"))?.look).toEqual({ color: "photos" });
    const family = await owner.post("/folders/look", { bucket: bucketId, key: "Taxes/", color: null, emoji: "👨‍👩‍👧" });
    expect(family.data.look).toEqual({ emoji: "👨‍👩‍👧" });
    const plain = await owner.post("/folders/look", { bucket: bucketId, key: "Taxes/", color: null, emoji: null });
    expect(plain.data.look).toEqual({});
    expect((await card(owner, bucketId, "Taxes/"))?.look).toEqual({});
    expect((getDb().prepare("select count(*) as n from folder_looks").get() as { n: number }).n).toBe(0);
    expect(fake.liveKeys("family-drive")).toEqual(["Taxes/2026.pdf"]);
  });

  it("turns down a colour it does not know, anything that is not one emoji, and a folder that is not there", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Taxes/2026.pdf", "x");
    await scan(owner, bucketId);
    const post = (body: Record<string, unknown>) => owner.post("/folders/look", { bucket: bucketId, key: "Taxes/", ...body });
    expect((await post({ color: "pink" })).status).toBe(400);
    expect((await post({ emoji: "🧾🧾" })).status).toBe(400);
    expect((await post({ emoji: "T" })).status).toBe(400);
    expect((await post({ emoji: "a long string that is not an emoji at all" })).status).toBe(400);
    expect((await post({ emoji: 7 })).status).toBe(400);
    expect((await owner.post("/folders/look", { bucket: bucketId, key: "Nowhere/", color: "files" })).status).toBe(404);
    expect((await owner.post("/folders/look", { bucket: bucketId, key: "Taxes/2026.pdf", color: "files" })).status).toBe(404);
    expect((await card(owner, bucketId, "Taxes/"))?.look).toEqual({});
  });

  it("is refused for someone who can only look", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Shared/Taxes/2026.pdf", "x");
    await scan(owner, bucketId);
    await owner.post("/folders/look", { bucket: bucketId, key: "Shared/Taxes/", color: "manage" });
    const guest = await viewerOf(owner, bucketId, "Shared/");
    expect((await guest.post("/folders/look", { bucket: bucketId, key: "Shared/Taxes/", color: "files" })).status).toBe(403);
    expect((await card(guest, bucketId, "Shared/Taxes/", "Shared/"))?.look).toEqual({ color: "manage" });
    expect((await new Client().post("/folders/look", { bucket: bucketId, key: "Shared/Taxes/", color: "files" })).status).toBe(401);
  });

  it("gives the same answer for a folder that is there and one that is not, to someone who cannot open either", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Clients/Acme/brief.pdf", "x");
    fake.put("family-drive", "Clients/Globex/brief.pdf", "x");
    await scan(owner, bucketId);
    const guest = await viewerOf(owner, bucketId, "Clients/Acme/", "editor");
    const ask = (who: Client, key: string) => who.post("/folders/look", { bucket: bucketId, key, color: "files" });
    const there = await ask(guest, "Clients/Globex/");
    const notThere = await ask(guest, "Clients/Initech/");
    expect(there.status).toBe(403);
    expect(notThere.status).toBe(403);
    expect(notThere.data).toEqual(there.data);
    const stranger = new Client();
    const strangerThere = await ask(stranger, "Clients/Globex/");
    const strangerNotThere = await ask(stranger, "Clients/Initech/");
    expect(strangerThere.status).toBe(401);
    expect(strangerNotThere.status).toBe(401);
    expect(strangerNotThere.data).toEqual(strangerThere.data);
    expect((await ask(guest, "Clients/Acme/")).status).toBe(200);
    expect((await ask(guest, "Clients/Acme/Missing/")).status).toBe(404);
    expect((getDb().prepare("select prefix from folder_looks").all() as { prefix: string }[]).map((r) => r.prefix)).toEqual(["Clients/Acme/"]);
  });

  it("follows the folder when it is renamed or moved, with the folders inside it", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Taxes/2026/a.pdf", "x");
    fake.put("family-drive", "Archive/keep.txt", "x");
    await scan(owner, bucketId);
    await owner.post("/folders/look", { bucket: bucketId, key: "Taxes/", color: "manage", emoji: "🧾" });
    await owner.post("/folders/look", { bucket: bucketId, key: "Taxes/2026/", color: "photos" });
    expect((await owner.post("/files/rename", { bucket: bucketId, key: "Taxes/", name: "Tax papers" })).status).toBe(200);
    expect((await card(owner, bucketId, "Tax papers/"))?.look).toEqual({ color: "manage", emoji: "🧾" });
    expect((await card(owner, bucketId, "Tax papers/2026/", "Tax papers/"))?.look).toEqual({ color: "photos" });
    expect((await owner.post("/files/move", { bucket: bucketId, keys: ["Tax papers/"], dest: "Archive/" })).status).toBe(200);
    expect((await card(owner, bucketId, "Archive/Tax papers/", "Archive/"))?.look).toEqual({ color: "manage", emoji: "🧾" });
    expect((await card(owner, bucketId, "Archive/Tax papers/2026/", "Archive/Tax papers/"))?.look).toEqual({ color: "photos" });
    expect((getDb().prepare("select count(*) as n from folder_looks").get() as { n: number }).n).toBe(2);
  });

  it("goes away when the folder is deleted", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Taxes/2026/a.pdf", "x");
    fake.put("family-drive", "Other/b.pdf", "x");
    await scan(owner, bucketId);
    await owner.post("/folders/look", { bucket: bucketId, key: "Taxes/", color: "manage" });
    await owner.post("/folders/look", { bucket: bucketId, key: "Taxes/2026/", emoji: "🧾" });
    await owner.post("/folders/look", { bucket: bucketId, key: "Other/", color: "files" });
    expect((await owner.post("/files/delete", { bucket: bucketId, keys: ["Taxes/"] })).status).toBe(200);
    const left = getDb().prepare("select prefix from folder_looks order by prefix").all() as { prefix: string }[];
    expect(left.map((r) => r.prefix)).toEqual(["Other/"]);
  });
});

describe("adding folder looks to a Drey that already has files", () => {
  const added = MIGRATIONS.find((m) => m.includes("create table folder_looks")) ?? "";

  it("only adds: no existing table or row is changed", () => {
    const statements = added.split(";").map((t) => t.trim()).filter(Boolean);
    expect(statements.length).toBe(2);
    for (const statement of statements) expect(statement).toMatch(/^create (table|index) /);
  });

  it("applies on top of the earlier version and leaves the files as they were", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Trip/beach.jpg", "x");
    await scan(owner, bucketId);
    const d = getDb();
    const before = d.prepare("select * from objects order by key").all();
    d.exec("drop table folder_looks");
    d.exec(added);
    expect(d.prepare("select * from objects order by key").all()).toEqual(before);
    expect((await owner.post("/folders/look", { bucket: bucketId, key: "Trip/", color: "photos" })).status).toBe(200);
  });
});
