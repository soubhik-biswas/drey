import { beforeEach, describe, expect, it } from "vitest";
import { freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { dropPlan, renameProblem } from "@/components/library/handling";
import { movedBefore } from "@/components/library/moving";
import { ApiError } from "@/client/api";
import { getDb } from "@/lib/db";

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

describe("a move that stops part way", () => {
  it("says which ones had already moved, so exactly those can be put back", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Photos/a.jpg", "a");
    fake.put("family-drive", "Photos/b.jpg", "b");
    fake.put("family-drive", "Photos/c.jpg", "c");
    fake.put("family-drive", "Photos/Goa/x.jpg", "x");
    await scan(owner, bucketId);
    fake.buckets.get("family-drive")!.keys.delete("Photos/b.jpg");

    const moved = await owner.post("/files/move", { bucket: bucketId, keys: ["Photos/a.jpg", "Photos/b.jpg", "Photos/c.jpg"], dest: "Photos/Goa/" });
    expect(moved.status).toBe(404);
    const error = (moved.data as { error: { message: string; moved?: number; to?: string[] } }).error;
    expect(error.message).toContain("b.jpg");
    expect(error.moved).toBe(1);
    expect(error.to).toEqual(["Photos/Goa/a.jpg"]);
    expect(fake.liveKeys("family-drive")).toEqual(["Photos/Goa/a.jpg", "Photos/Goa/x.jpg", "Photos/c.jpg"]);

    const log = getDb().prepare("select detail from activity where action = 'file.move'").get() as { detail: string };
    expect(JSON.parse(log.detail)).toEqual({ keys: ["Photos/a.jpg", "Photos/b.jpg", "Photos/c.jpg"], dest: "Photos/Goa/", count: 1, partial: true });

    const to = movedBefore(new ApiError(moved.status, error.message, "not_found", error));
    expect(to).toEqual(["Photos/Goa/a.jpg"]);
    const back = await owner.post("/files/move", { bucket: bucketId, keys: to, dest: "Photos/" });
    expect(back.status).toBe(200);
    expect(fake.liveKeys("family-drive")).toEqual(["Photos/Goa/x.jpg", "Photos/a.jpg", "Photos/c.jpg"]);
  });

  it("counts a folder that moved whole as one thing to put back", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Photos/Trip/1.jpg", "1");
    fake.put("family-drive", "Photos/Trip/2.jpg", "2");
    fake.put("family-drive", "Photos/b.jpg", "b");
    fake.put("family-drive", "Photos/Goa/x.jpg", "x");
    await scan(owner, bucketId);
    fake.buckets.get("family-drive")!.keys.delete("Photos/b.jpg");

    const moved = await owner.post("/files/move", { bucket: bucketId, keys: ["Photos/Trip/", "Photos/b.jpg"], dest: "Photos/Goa/" });
    expect(moved.status).toBe(404);
    const error = (moved.data as { error: { moved?: number; to?: string[] } }).error;
    expect(error.moved).toBe(2);
    expect(error.to).toEqual(["Photos/Goa/Trip/"]);
  });

  it("offers nothing to undo when it stopped before anything moved", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Photos/a.jpg", "a");
    fake.put("family-drive", "Photos/b.jpg", "b");
    fake.put("family-drive", "Photos/Goa/x.jpg", "x");
    await scan(owner, bucketId);
    fake.buckets.get("family-drive")!.keys.delete("Photos/a.jpg");

    const moved = await owner.post("/files/move", { bucket: bucketId, keys: ["Photos/a.jpg", "Photos/b.jpg"], dest: "Photos/Goa/" });
    expect(moved.status).toBe(404);
    const error = (moved.data as { error: { message: string; to?: string[] } }).error;
    expect(error.to).toBeUndefined();
    expect(movedBefore(new ApiError(moved.status, error.message, "not_found", error))).toEqual([]);
    expect(getDb().prepare("select count(*) as n from activity where action = 'file.move'").get()).toEqual({ n: 0 });
    expect(fake.liveKeys("family-drive")).toEqual(["Photos/Goa/x.jpg", "Photos/b.jpg"]);
  });

  it("reads what moved only from a server answer, and only paths", () => {
    expect(movedBefore(new Error("offline"))).toEqual([]);
    expect(movedBefore(new ApiError(502, "stopped", "s3_error", { to: "Photos/a.jpg" }))).toEqual([]);
    expect(movedBefore(new ApiError(502, "stopped", "s3_error", { to: ["Photos/Goa/a.jpg", 7, null] }))).toEqual(["Photos/Goa/a.jpg"]);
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
