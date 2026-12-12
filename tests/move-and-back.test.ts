import { beforeEach, describe, expect, it } from "vitest";
import { freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { dropPlan, renameProblem } from "@/components/library/handling";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

describe("dragging files onto a folder and undoing it", () => {
  it("moves them in, reports where they went, and the same call puts them back", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Photos/a.jpg", "a");
    fake.put("family-drive", "Photos/b.jpg", "b");
    fake.put("family-drive", "Photos/Goa/c.jpg", "c");
    await scan(owner, bucketId);

    const plan = dropPlan(["Photos/a.jpg", "Photos/b.jpg"], "Photos/Goa/", "Photos/");
    const moved = await owner.post("/files/move", { bucket: bucketId, keys: plan!.keys, dest: plan!.dest });
    expect(moved.status).toBe(200);
    const to = (moved.data as { to: string[] }).to;
    expect(to).toEqual(["Photos/Goa/a.jpg", "Photos/Goa/b.jpg"]);
    expect(fake.liveKeys("family-drive")).toEqual(["Photos/Goa/a.jpg", "Photos/Goa/b.jpg", "Photos/Goa/c.jpg"]);

    const back = await owner.post("/files/move", { bucket: bucketId, keys: to, dest: "Photos/" });
    expect(back.status).toBe(200);
    expect(fake.liveKeys("family-drive")).toEqual(["Photos/Goa/c.jpg", "Photos/a.jpg", "Photos/b.jpg"]);
  });

  it("never overwrites: a file with the same name in the folder stops the move and nothing changes", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Photos/a.jpg", "mine");
    fake.put("family-drive", "Photos/Goa/a.jpg", "theirs");
    await scan(owner, bucketId);
    const moved = await owner.post("/files/move", { bucket: bucketId, keys: ["Photos/a.jpg"], dest: "Photos/Goa/" });
    expect(moved.status).toBe(409);
    expect(fake.liveKeys("family-drive")).toEqual(["Photos/Goa/a.jpg", "Photos/a.jpg"]);
  });
});

describe("renaming in place", () => {
  it("refuses a name that is taken, on the page first and on the server as well", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Photos/a.jpg", "a");
    fake.put("family-drive", "Photos/b.jpg", "b");
    await scan(owner, bucketId);
    expect(renameProblem("b.jpg", new Set(["b.jpg"]))).toContain("already here");
    const clash = await owner.post("/files/rename", { bucket: bucketId, key: "Photos/a.jpg", name: "b.jpg" });
    expect(clash.status).toBe(409);
    const ok = await owner.post("/files/rename", { bucket: bucketId, key: "Photos/a.jpg", name: "Sunset at Palolem.jpg" });
    expect((ok.data as { to: string[] }).to).toEqual(["Photos/Sunset at Palolem.jpg"]);
    expect(fake.liveKeys("family-drive")).toEqual(["Photos/Sunset at Palolem.jpg", "Photos/b.jpg"]);
  });
});
