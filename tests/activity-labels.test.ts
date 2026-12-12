import { beforeEach, describe, expect, it } from "vitest";
import { freshEnv, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { actorLabel, sourceLabel } from "@/client/activity-labels";
import { logActivity } from "@/lib/activity";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

describe("where an activity came from", () => {
  it("says who did it and where in plain words", () => {
    expect(sourceLabel("web", true)).toBe("You, in the browser");
    expect(sourceLabel("web", false)).toBe("In the browser");
    expect(sourceLabel(null, true)).toBe("You, in the browser");
    expect(sourceLabel("phone", true)).toBe("You, on a phone");
    expect(sourceLabel("worker", false)).toBe("Drey, in the background");
    expect(sourceLabel("link", false)).toBe("Through a shared link");
    expect(actorLabel("Worker", "worker")).toBe("Drey");
    expect(actorLabel("Ritika Sen", "web")).toBe("Ritika Sen");
  });

  it("marks the rows the signed-in owner made", async () => {
    const { owner } = await setupOwner(fake);
    logActivity(null, "share.expire", null, "Photos/");
    const rows = ((await owner.get("/activity")).data as { items: { source: string; mine: boolean }[] }).items;
    expect(rows.find((r) => r.source === "worker")?.mine).toBe(false);
    expect(rows.some((r) => r.source !== "worker" && r.mine)).toBe(true);
  });
});
