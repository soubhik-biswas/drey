import { beforeEach, describe, expect, it } from "vitest";
import { freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { MIN_PASSPHRASE } from "@/client/vault-crypto";
import { MASCOT_ART } from "@/components/ui/brand-art";
import { validatePassword } from "@/lib/auth";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

describe("illustrations", () => {
  it("draw their letters as shapes, so no stray text reaches the page", () => {
    for (const art of Object.values(MASCOT_ART)) expect(art.art).not.toContain("<text");
  });
});

describe("vault passphrase", () => {
  it("has the same minimum length as an account password", () => {
    expect(() => validatePassword("x".repeat(MIN_PASSPHRASE - 1))).toThrow();
    expect(validatePassword("x".repeat(MIN_PASSPHRASE))).toHaveLength(MIN_PASSPHRASE);
  });
});

describe("Places with no saved locations", () => {
  it("says how many photos there are, so the page can tell none of them carry a location", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const none = (await owner.get("/places")).data as { photos: number; places: unknown[] };
    expect(none).toMatchObject({ photos: 0, places: [] });
    fake.put("family-drive", "Trip/beach.jpg", "x");
    fake.put("family-drive", "Trip/clip.mp4", "x");
    fake.put("family-drive", "Trip/notes.txt", "x");
    await scan(owner, bucketId);
    const some = (await owner.get("/places")).data as { photos: number; places: unknown[] };
    expect(some).toMatchObject({ photos: 2, places: [] });
  });
});
