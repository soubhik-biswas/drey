import { beforeEach, describe, expect, it } from "vitest";
import { freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

describe("search results", () => {
  it("puts names that start with the words first, then sorts by name", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    for (const n of ["26995", "26996", "26993", "26994", "26997", "26986"]) fake.put("family-drive", `Shoot/RK2${n}.jpg`, "x");
    fake.put("family-drive", "Shoot/best-of-RK269.jpg", "x");
    fake.put("family-drive", "RK269 selects/cover.jpg", "x");
    await scan(owner, bucketId);
    getDb().prepare("update objects set thumb = 'ok' where key = ?").run("Shoot/RK226986.jpg");
    const hits = ((await owner.get("/search?q=RK2269")).data as { hits: { name: string; folder: boolean; thumb?: boolean }[] }).hits.filter((h) => !h.folder);
    expect(hits.map((h) => h.name)).toEqual(["RK226986.jpg", "RK226993.jpg", "RK226994.jpg", "RK226995.jpg", "RK226996.jpg", "RK226997.jpg"]);
    expect(hits[0].thumb).toBe(true);
    expect(hits[1].thumb).toBe(false);
    const mixed = ((await owner.get("/search?q=RK269")).data as { hits: { name: string; folder: boolean }[] }).hits.filter((h) => !h.folder);
    expect(mixed.map((h) => h.name)).toEqual(["best-of-RK269.jpg", "cover.jpg"]);
  });
});
