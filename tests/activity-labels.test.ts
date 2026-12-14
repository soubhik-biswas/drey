import { beforeEach, describe, expect, it } from "vitest";
import { freshEnv, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { actorLabel, sourceLabel } from "@/client/activity-labels";
import { activityLine, activityPath, manyStorages } from "@/client/activity-sentence";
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

describe("how an activity line names the place", () => {
  const row = (action: string, key: string | null, bucket_name: string | null = "family-drive") => ({ action, key, bucket_name });

  it("puts the file first and the folder second for a file request, with no storage name", () => {
    expect(activityLine(row("request.upload", "zz-invite-test/qa-from-request.txt"), "sent a file through a file request", false)).toEqual({
      verb: "sent",
      path: "qa-from-request.txt",
      tail: "to “zz-invite-test” through a file request",
    });
    expect(activityLine(row("request.upload", "Wedding 2026/Neha Kar/Reception/IMG_1.jpg"), "", false).tail).toBe("to “Reception” through a file request");
    expect(activityLine(row("request.upload", "top.txt"), "", false).tail).toBe("to “family-drive” through a file request");
  });

  it("leaves the storage name out of a path while there is only one storage", () => {
    expect(activityLine(row("file.upload", "Photos/Goa 2026/DSC_4001.jpg"), "uploaded", false)).toEqual({ verb: "uploaded", path: "Photos/Goa 2026/DSC_4001.jpg", tail: "" });
    expect(activityPath(row("file.upload", "Photos/a.jpg"), true)).toBe("family-drive/Photos/a.jpg");
  });

  it("names the storage when the line is about the storage itself", () => {
    expect(activityPath(row("bucket.scan", null), false)).toBe("family-drive");
    expect(activityPath(row("share.link", ""), false)).toBe("family-drive");
    expect(activityPath(row("vault.create", "Papers", null), false)).toBe("Papers");
    expect(activityPath(row("auth.signin", null, null), false)).toBe("");
  });

  it("shows storage names only when the list covers more than one", () => {
    expect(manyStorages([{ bucket_name: "family-drive" }, { bucket_name: null }, { bucket_name: "family-drive" }])).toBe(false);
    expect(manyStorages([{ bucket_name: "family-drive" }, { bucket_name: "archive-drive" }])).toBe(true);
  });
});
