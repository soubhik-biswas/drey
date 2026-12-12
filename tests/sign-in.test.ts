import { beforeEach, describe, expect, it } from "vitest";
import { freshEnv, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { anyPasskey } from "@/lib/auth";
import { getDb } from "@/lib/db";
import config from "../next.config";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

describe("sign-in", () => {
  it("offers a passkey first only once someone has one", async () => {
    await setupOwner(fake);
    expect(anyPasskey()).toBe(false);
    getDb().prepare("insert into passkeys (id, user_id, public_key, counter, created_at) values ('cred-1', 1, x'00', 0, 1)").run();
    expect(anyPasskey()).toBe(true);
  });

  it("sends /login to the sign-in page", async () => {
    expect(await config.redirects!()).toContainEqual({ source: "/login", destination: "/signin", permanent: false });
  });
});
