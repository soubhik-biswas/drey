import { beforeEach, describe, expect, it } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { linkAddress, linkBase, linkPlace } from "@/client/link-address";
import { shownPath, whereLabel, type Detail } from "@/components/viewer/detail";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});
const DAY = 86400_000;
const SHARED = "Clients/Acme/Wedding/";

type Crumb = { name: string; prefix: string };

async function withLink(target: string) {
  const ctx = await setupOwner(fake);
  fake.put("family-drive", `${SHARED}haldi-01.jpg`, "a");
  fake.put("family-drive", `${SHARED}Day 1/mehndi-01.jpg`, "b");
  fake.put("family-drive", "Clients/Acme/contract.pdf", "c");
  await scan(ctx.owner, ctx.bucketId);
  const s = await ctx.owner.post("/shares", { bucket: ctx.bucketId, target, kind: "link", role: "viewer", endsAt: Date.now() + 10 * DAY });
  expect(s.status).toBe(200);
  const token = s.data.url.split("/l/")[1] as string;
  return { ...ctx, token, visitor: new Client({ "x-drey-link": token }) };
}

const list = (bucketId: number, prefix: string) => `/list?bucket=${bucketId}&prefix=${encodeURIComponent(prefix)}`;

describe("what someone with a public link is told", () => {
  it("starts the trail at the shared folder and never names the storage", async () => {
    const { visitor, bucketId } = await withLink(SHARED);
    const top = await visitor.get(list(bucketId, SHARED));
    expect(top.status).toBe(200);
    expect(top.data.bucket.name).toBe("Wedding");
    expect(top.data.crumbs.map((c: Crumb) => c.name)).toEqual(["Wedding"]);
    expect(JSON.stringify(top.data)).not.toContain("family-drive");

    const inside = await visitor.get(list(bucketId, `${SHARED}Day 1/`));
    expect(inside.data.crumbs.map((c: Crumb) => c.name)).toEqual(["Wedding", "Day 1"]);
    expect(inside.data.crumbs.every((c: Crumb & { accessible: boolean }) => c.accessible)).toBe(true);
    expect(JSON.stringify(inside.data)).not.toContain("family-drive");
  });

  it("leaves out when the folder was last checked and the button that checks it again", async () => {
    const { owner, visitor, bucketId } = await withLink(SHARED);
    const seen = await visitor.get(list(bucketId, SHARED));
    expect(seen.data).toMatchObject({ canCheck: false, checkedAt: null });
    const own = await owner.get(list(bucketId, SHARED));
    expect(own.data.canCheck).toBe(true);
    expect(own.data.checkedAt).toBeGreaterThan(0);
  });

  it("still gives the owner the storage name and the whole trail", async () => {
    const { owner, bucketId } = await withLink(SHARED);
    const own = await owner.get(list(bucketId, SHARED));
    expect(own.data.bucket.name).toBe("family-drive");
    expect(own.data.crumbs.map((c: Crumb) => c.name)).toEqual(["family-drive", "Clients", "Acme", "Wedding"]);
  });

  it("calls a link to everything Shared files", async () => {
    const { visitor, bucketId, token } = await withLink("");
    const top = await visitor.get(list(bucketId, ""));
    expect(top.data.bucket.name).toBe("Shared files");
    expect(top.data.crumbs.map((c: Crumb) => c.name)).toEqual(["Shared files"]);
    const deep = await visitor.get(list(bucketId, "Clients/Acme/"));
    expect(deep.data.crumbs.map((c: Crumb) => c.name)).toEqual(["Shared files", "Clients", "Acme"]);
    const info = await visitor.get(`/links/${token}`);
    expect(info.data.targetName).toBe("Shared files");
    expect(JSON.stringify(info.data)).not.toContain("family-drive");
  });

  it("opens the link without the storage name, and says nothing about the owner for a made-up address", async () => {
    const { visitor, token } = await withLink(SHARED);
    const info = await visitor.get(`/links/${token}`);
    expect(info.data).toMatchObject({ state: "ok", targetName: "Wedding", ownerName: "Ritika Sen" });
    expect(info.data).not.toHaveProperty("bucketName");
    expect(JSON.stringify(info.data)).not.toContain("family-drive");

    const made = await new Client().get("/links/not-a-real-link");
    expect(made.data).toMatchObject({ state: "unknown", ownerName: null });
    expect(JSON.stringify(made.data)).not.toContain("Ritika");
    expect(JSON.stringify(made.data)).not.toContain("ritika@example.com");
  });

  it("names a file's place from the shared folder down", async () => {
    const { owner, visitor, bucketId } = await withLink(SHARED);
    const key = `${SHARED}Day 1/mehndi-01.jpg`;
    const seen = await visitor.get(`/object?bucket=${bucketId}&key=${encodeURIComponent(key)}`);
    expect(seen.status).toBe(200);
    expect(seen.data.bucket.name).toBe("Wedding");
    expect(seen.data.hidden).toBe("Clients/Acme/".length);
    expect(shownPath(seen.data)).toBe("Wedding/Day 1/mehndi-01.jpg");
    expect(whereLabel(seen.data as Detail)).toBe("Wedding / Day 1");

    const own = await owner.get(`/object?bucket=${bucketId}&key=${encodeURIComponent(key)}`);
    expect(own.data.hidden).toBe(0);
    expect(whereLabel(own.data as Detail)).toBe("Clients / Acme / Wedding / Day 1");

    const storages = await visitor.get("/buckets");
    expect(storages.data.buckets).toEqual([{ id: bucketId, name: "Wedding" }]);
  });

  it("shares one file without its folder's name", async () => {
    const { visitor, bucketId } = await withLink("Clients/Acme/contract.pdf");
    const seen = await visitor.get(`/object?bucket=${bucketId}&key=${encodeURIComponent("Clients/Acme/contract.pdf")}`);
    expect(seen.status).toBe(200);
    expect(seen.data.bucket.name).toBe("Shared files");
    expect(shownPath(seen.data)).toBe("contract.pdf");
    expect(whereLabel(seen.data as Detail)).toBe("Shared files");
  });
});

describe("addresses on a public link", () => {
  it("count from the shared folder, so nothing above it shows in the address bar", () => {
    const base = linkBase(SHARED, "folder");
    expect(linkAddress("tok", base, "in", SHARED)).toBe("/l/tok");
    expect(linkAddress("tok", base, "in", `${SHARED}Day 1/`)).toBe("/l/tok?in=Day%201%2F");
    expect(linkAddress("tok", base, "file", `${SHARED}Day 1/mehndi-01.jpg`)).toBe("/l/tok?file=Day%201%2Fmehndi-01.jpg");
    expect(linkAddress("tok", base, "file", `${SHARED}haldi-01.jpg`)).not.toContain("Acme");
  });

  it("find the same place again, and still open addresses copied earlier", () => {
    const base = linkBase(SHARED, "folder");
    expect(linkPlace(base, "Day 1/", null)).toBe(`${SHARED}Day 1/`);
    expect(linkPlace(base, null, `${SHARED}Day 1/`)).toBe(`${SHARED}Day 1/`);
    expect(linkPlace(base, null, "Clients/Other/")).toBeNull();
    expect(linkPlace(base, null, null)).toBeNull();
  });

  it("treat a single shared file as sitting at the top", () => {
    expect(linkBase("Clients/Acme/contract.pdf", "file")).toBe("Clients/Acme/");
    expect(linkBase("contract.pdf", "file")).toBe("");
    expect(linkBase("", "bucket")).toBe("");
  });
});
