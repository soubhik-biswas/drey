import { beforeEach, describe, expect, it } from "vitest";
import { freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

type Listed = { archived: boolean; folders: { key: string; archived: boolean }[] };

describe("bringing a folder back", () => {
  it("is only offered for folders that hold archived files", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Trips/Goa/a.jpg", "a");
    fake.put("family-drive", "Old/2019/tax.pdf", "t", "DEEP_ARCHIVE");
    fake.put("family-drive", "Old/notes.txt", "n");
    await scan(owner, bucketId);
    const root = (await owner.get(`/list?bucket=${bucketId}&prefix=`)).data as Listed;
    expect(root.archived).toBe(true);
    expect(Object.fromEntries(root.folders.map((f) => [f.key, f.archived]))).toEqual({ "Old/": true, "Trips/": false });
    const trips = (await owner.get(`/list?bucket=${bucketId}&prefix=${encodeURIComponent("Trips/")}`)).data as Listed;
    expect(trips.archived).toBe(false);
    const old = (await owner.get(`/list?bucket=${bucketId}&prefix=${encodeURIComponent("Old/")}`)).data as Listed;
    expect(old.archived).toBe(true);
    expect(old.folders).toMatchObject([{ key: "Old/2019/", archived: true }]);
  });
});
