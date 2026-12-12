import { beforeEach, describe, expect, it } from "vitest";
import { freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

describe("sharing while email is not set up", () => {
  it("tells the share dialog before anything is sent, then hands back a link to copy", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Trip/beach.jpg", "x");
    await scan(owner, bucketId);
    const before = (await owner.get(`/shares?bucket=${bucketId}&target=${encodeURIComponent("Trip/")}`)).data as { mail: boolean };
    expect(before.mail).toBe(false);
    const made = await owner.post("/shares", { bucket: bucketId, target: "Trip/", kind: "user", email: "meera@example.com", role: "viewer", endsAt: Date.now() + 7 * 86400_000 });
    expect(made.status).toBe(200);
    expect(made.data.emailed).toBe(false);
    expect(String(made.data.url)).toContain("/invite/");
  });
});
