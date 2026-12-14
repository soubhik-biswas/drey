import { describe, expect, it, beforeEach } from "vitest";
import { freshEnv, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { showsAtOnce } from "@/components/library/known-listing";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

describe("opening a folder Drey has just made", () => {
  it("is already known to be empty, so the empty state need not wait for the storage", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    expect((await owner.post("/folders", { bucket: bucketId, prefix: "", name: "Fresh" })).status).toBe(200);
    const known = await owner.get(`/list?bucket=${bucketId}&prefix=${encodeURIComponent("Fresh/")}&peek=1`);
    expect(known.status).toBe(200);
    expect(known.data).toMatchObject({ folders: [], files: [], error: null });
    expect(known.data.checkedAt).toEqual(expect.any(Number));
  });
});

describe("showing a folder before the storage answers", () => {
  const empty = { folders: [], files: [], error: null };

  it("shows what is already known", () => {
    expect(showsAtOnce({ ...empty, files: [{}], checkedAt: null })).toBe(true);
    expect(showsAtOnce({ ...empty, folders: [{}], checkedAt: null })).toBe(true);
  });

  it("shows an empty folder at once only when it has been checked", () => {
    expect(showsAtOnce({ ...empty, checkedAt: 1 })).toBe(true);
    expect(showsAtOnce({ ...empty, checkedAt: null })).toBe(false);
  });
});
