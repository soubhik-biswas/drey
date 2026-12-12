import { beforeEach, describe, expect, it } from "vitest";
import { freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

describe("copies while the storage is still being read", () => {
  it("only calls the list complete after a full read has finished", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "a.txt", "one");
    const before = (await owner.get("/cleanup/duplicates")).data as { scanned: boolean; totalGroups: number };
    expect(before).toMatchObject({ scanned: false, totalGroups: 0 });
    await scan(owner, bucketId);
    expect(((await owner.get("/cleanup/duplicates")).data as { scanned: boolean }).scanned).toBe(true);
    getDb().prepare("update buckets set scan_state = 'running' where id = ?").run(bucketId);
    expect(((await owner.get("/cleanup/duplicates")).data as { scanned: boolean }).scanned).toBe(false);
  });
});
