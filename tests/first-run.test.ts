import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client, freshEnv, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { setRegionLookup } from "@/lib/buckets";
import { iamPolicy, iamPolicyText } from "@/lib/iam-policy";
import { ownName } from "@/components/shell/own-name";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});
afterEach(() => setRegionLookup(null));

describe("finding where a storage lives", () => {
  it("fills in the region from the storage name", async () => {
    const { owner } = await setupOwner(fake);
    const asked: string[] = [];
    setRegionLookup(async (name) => (asked.push(name), { status: 301, region: "ap-south-1" }));
    expect((await owner.post("/buckets/region", { name: " family-drive " })).data).toEqual({ region: "ap-south-1", regionName: "Mumbai", missing: false });
    expect(asked).toEqual(["family-drive"]);
  });

  it("says when no storage has that name, and falls back to the picker when Amazon can't be reached", async () => {
    const { owner } = await setupOwner(fake);
    setRegionLookup(async () => ({ status: 404, region: null }));
    expect((await owner.post("/buckets/region", { name: "no-such-drive" })).data).toEqual({ region: null, regionName: null, missing: true });
    setRegionLookup(async () => {
      throw new Error("offline");
    });
    expect((await owner.post("/buckets/region", { name: "family-drive" })).data).toEqual({ region: null, regionName: null, missing: false });
    setRegionLookup(async () => ({ status: 200, region: "not a region" }));
    expect((await owner.post("/buckets/region", { name: "family-drive" })).data.region).toBeNull();
  });

  it("refuses a name that can't be a storage name, and anyone but the owner", async () => {
    const { owner } = await setupOwner(fake);
    setRegionLookup(async () => ({ status: 200, region: "us-east-1" }));
    expect((await owner.post("/buckets/region", { name: "Bad Name/../x" })).status).toBe(400);
    expect((await new Client().post("/buckets/region", { name: "family-drive" })).status).not.toBe(200);
  });
});

describe("the permissions Drey asks for", () => {
  it("are the same in the setup guide and in docs/iam-policy.md", () => {
    const doc = fs.readFileSync(path.join(__dirname, "..", "docs", "iam-policy.md"), "utf8");
    const block = /```json\n([\s\S]*?)```/.exec(doc)![1];
    expect(JSON.parse(block)).toEqual(iamPolicy());
  });

  it("fills in the storage name", () => {
    expect(iamPolicyText(" biswas-family-drive ")).toContain('"arn:aws:s3:::biswas-family-drive/*"');
    expect(iamPolicyText("")).toContain("arn:aws:s3:::YOUR-BUCKET");
  });
});

describe("the name under the logo", () => {
  it("is shown only when the owner gave this Drey a name of its own", () => {
    expect(ownName("Drey")).toBeNull();
    expect(ownName(" drey ")).toBeNull();
    expect(ownName("Sen Home")).toBe("Sen Home");
  });
});
