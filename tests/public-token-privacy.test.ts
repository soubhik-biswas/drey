import { beforeEach, describe, expect, it } from "vitest";
import { Client, freshEnv, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

describe("made-up addresses on public pages", () => {
  it("say nothing about who owns this Drey", async () => {
    await setupOwner(fake);
    const stranger = new Client();
    for (const path of ["/links/nope", "/requests/nope", "/album-invites/nope", "/invites/nope"]) {
      const r = await stranger.get(path);
      expect(r.status, path).toBe(200);
      expect(["unknown", "invalid"], path).toContain(r.data.state);
      expect(JSON.stringify(r.data), path).not.toMatch(/Ritika|ritika@example\.com/);
    }
  });
});
