import { beforeEach, describe, expect, it } from "vitest";
import { freshEnv, setupOwner } from "./helpers";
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

  it("stays away once hidden", async () => {
    const { owner } = await setupOwner(fake);
    expect((await owner.post("/home/getting-started/hide", {})).status).toBe(200);
    expect(await steps(owner)).toBeNull();
  });
});
