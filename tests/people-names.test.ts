import { beforeEach, describe, expect, it } from "vitest";
import { freshEnv, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { initials } from "@/components/ui/Avatar";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

describe("who has access", () => {
  it("names the owner, so their picture shows their own initials", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const r = await owner.get(`/shares?bucket=${bucketId}&target=`);
    expect(r.data.owner).toEqual({ name: "Ritika Sen", email: "ritika@example.com" });
    expect(initials(r.data.owner.name)).toBe("RS");
    expect(initials("ananya.kar@example.com")).toBe("AK");
  });
});
