import { beforeEach, describe, expect, it } from "vitest";
import { freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { stripOf } from "@/components/viewer/detail";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

describe("the strip of nearby photos in the viewer", () => {
  it("lists the photos around the open one, in the folder's order", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    for (let i = 1; i <= 30; i++) fake.put("family-drive", `Shoot/p${String(i).padStart(2, "0")}.jpg`, "x");
    fake.put("family-drive", "Shoot/readme.txt", "x");
    await scan(owner, bucketId);
    const d = (await owner.get(`/object?bucket=${bucketId}&key=${encodeURIComponent("Shoot/p25.jpg")}`)).data as { strip: { key: string; thumb: boolean }[]; prev: string; next: string };
    const keys = d.strip.map((s) => s.key);
    expect(keys[0]).toBe("Shoot/p05.jpg");
    expect(keys[keys.length - 1]).toBe("Shoot/p30.jpg");
    expect(keys).toContain("Shoot/p25.jpg");
    expect(keys).not.toContain("Shoot/readme.txt");
    expect(keys[keys.indexOf("Shoot/p25.jpg") - 1]).toBe(d.prev);
    expect(keys[keys.indexOf("Shoot/p25.jpg") + 1]).toBe(d.next);
  });

  it("falls back to the previous and next file when no strip was sent", () => {
    expect(stripOf({ key: "b.jpg", prev: "a.jpg", next: null }).map((s) => s.key)).toEqual(["a.jpg", "b.jpg"]);
  });
});
