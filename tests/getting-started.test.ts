import { beforeEach, describe, expect, it } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

describe("getting started on Home", () => {
  type Started = { started: { id: string; done: boolean }[] | null };
  const steps = async (owner: Awaited<ReturnType<typeof setupOwner>>["owner"]) => ((await owner.get("/home")).data as Started).started;

  it("lists what is left to do and ticks off what is done", async () => {
    const { owner } = await setupOwner(fake);
    expect(await steps(owner)).toEqual([
      { id: "passkey", done: false },
      { id: "email", done: false },
      { id: "deleted", done: true },
      { id: "invite", done: false },
      { id: "album", done: false },
    ]);
    const made = await owner.post("/albums", { name: "Goa" });
    expect(made.status).toBe(200);
    expect((await steps(owner))!.find((s) => s.id === "album")!.done).toBe(true);
  });

  it("asks for deleted files to be kept when the storage does not keep them", async () => {
    const { owner } = await setupOwner(fake, { versioning: false });
    expect((await steps(owner))!.find((s) => s.id === "deleted")!.done).toBe(false);
  });

  it("ticks off inviting someone only once a guest has accepted", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Wedding 2026/haldi-01.jpg", "a");
    await scan(owner, bucketId);
    const invite = async () => (await steps(owner))!.find((s) => s.id === "invite")!.done;
    const s = await owner.post("/shares", { bucket: bucketId, target: "Wedding 2026/", kind: "user", email: "ananya@example.com", role: "viewer", endsAt: Date.now() + 7 * 86400_000 });
    expect(await invite()).toBe(false);
    await owner.post("/shares", { bucket: bucketId, target: "Wedding 2026/", kind: "link", role: "viewer", endsAt: Date.now() + 7 * 86400_000 });
    expect(await invite()).toBe(false);
    const guest = new Client();
    expect((await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Ananya Kar", password: "long-enough-pass" })).status).toBe(200);
    expect(await invite()).toBe(true);
  });

  it("stays away once hidden", async () => {
    const { owner } = await setupOwner(fake);
    expect((await owner.post("/home/getting-started/hide", {})).status).toBe(200);
    expect(await steps(owner)).toBeNull();
  });
});
