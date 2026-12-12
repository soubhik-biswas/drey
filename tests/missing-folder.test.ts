import { beforeEach, describe, expect, it } from "vitest";
import { freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

describe("a path that is not a folder", () => {
  it("is not added to the index when someone opens it", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Trip/beach.jpg", "x");
    await scan(owner, bucketId);
    const missing = await owner.get(`/list?bucket=${bucketId}&prefix=${encodeURIComponent("Trip/beach.jpg/")}`);
    expect(missing.status).toBe(404);
    const hits = ((await owner.get("/search?q=beach")).data as { hits: { name: string; folder: boolean }[] }).hits;
    expect(hits.filter((h) => h.folder)).toEqual([]);
    expect((await owner.get(`/list?bucket=${bucketId}&prefix=Trip/`)).status).toBe(200);
  });
});
