import { describe, expect, it, beforeEach } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});
const DAY = 86400_000;
const T = Date.UTC(2026, 10, 20, 12, 0, 0);

function seed(entries: [action: string, at: number][]) {
  getDb().prepare("delete from activity").run();
  const insert = getDb().prepare("insert into activity (at, actor, action, source) values (?, 'Ritika Sen', ?, 'web')");
  for (const [action, at] of entries) insert.run(at, action);
}

const actions = (items: { action: string }[]) => items.map((i) => i.action);

describe("activity date range", () => {
  it("keeps returning everything when no range is given", async () => {
    const { owner } = await setupOwner(fake);
    seed([
      ["file.upload", T - 40 * DAY],
      ["file.rename", T - 3 * DAY],
      ["file.delete", T],
    ]);
    const r = await owner.get("/activity");
    expect(r.status).toBe(200);
    expect(actions(r.data.items)).toEqual(["file.delete", "file.rename", "file.upload"]);
    expect(r.data.actors).toEqual(["Ritika Sen"]);
  });

  it("filters the list by from and to, both inclusive", async () => {
    const { owner } = await setupOwner(fake);
    seed([
      ["file.upload", T - 40 * DAY],
      ["file.rename", T - 7 * DAY],
      ["file.move", T - 3 * DAY],
      ["file.delete", T],
    ]);
    expect(actions((await owner.get(`/activity?from=${T - 7 * DAY}`)).data.items)).toEqual(["file.delete", "file.move", "file.rename"]);
    expect(actions((await owner.get(`/activity?to=${T - 7 * DAY}`)).data.items)).toEqual(["file.rename", "file.upload"]);
    expect(actions((await owner.get(`/activity?from=${T - 7 * DAY}&to=${T - DAY}`)).data.items)).toEqual(["file.move", "file.rename"]);
    expect(actions((await owner.get(`/activity?from=${T}&to=${T}`)).data.items)).toEqual(["file.delete"]);
    expect((await owner.get(`/activity?from=${T + 1}`)).data.items).toEqual([]);
  });

  it("combines the range with the other filters and paging", async () => {
    const { owner } = await setupOwner(fake);
    const entries: [string, number][] = [["auth.signin", T - 2 * DAY]];
    for (let i = 0; i < 120; i++) entries.push(["file.upload", T - DAY + i * 1000]);
    entries.push(["file.upload", T - 30 * DAY]);
    seed(entries);
    const from = T - 5 * DAY;
    const first = await owner.get(`/activity?from=${from}&action=file.`);
    expect(first.data.items).toHaveLength(100);
    const last = first.data.items[99].id;
    const next = await owner.get(`/activity?from=${from}&action=file.&before=${last}`);
    expect(next.data.items).toHaveLength(20);
    expect(next.data.items.every((i: { at: number; action: string }) => i.at >= from && i.action === "file.upload")).toBe(true);
  });

  it("exports only the range to CSV, with the dates in the file name", async () => {
    const { owner } = await setupOwner(fake);
    expect((await owner.patch("/settings", { timeZone: "Asia/Kolkata" })).status).toBe(200);
    seed([
      ["file.upload", T - 40 * DAY],
      ["file.rename", T - 3 * DAY],
      ["file.delete", T],
    ]);
    const csv = await owner.call("GET", `/activity.csv?from=${T - 7 * DAY}&to=${T}`);
    expect(csv.status).toBe(200);
    const lines = (csv.data as string).trim().split("\n");
    expect(lines[0]).toBe("time,who,action,bucket,path,source,detail");
    expect(lines.slice(1).map((l) => l.split(",").find((c) => c.startsWith("file.")))).toEqual(["file.delete", "file.rename"]);
    expect(csv.headers.get("content-disposition")).toBe('attachment; filename="drey-activity-2026-11-13-to-2026-11-20.csv"');

    const all = await owner.call("GET", "/activity.csv");
    expect((all.data as string).trim().split("\n")).toHaveLength(4);
    expect(all.headers.get("content-disposition")).toBe('attachment; filename="drey-activity.csv"');
  });

  it("turns away ranges that aren't real times", async () => {
    const { owner } = await setupOwner(fake);
    for (const q of ["from=abc", "from=-5", "from=1.5", "to=1e12", "from=99999999999999999", "to=9000000000000000", `from=${T}&to=${T - 1}`]) {
      for (const path of ["/activity", "/activity.csv"]) {
        const r = await owner.get(`${path}?${q}`);
        expect(r.status, `${path}?${q}`).toBe(400);
        expect(r.data.error.code).toBe("invalid_range");
      }
    }
    expect((await owner.get("/activity?from=&to=")).status).toBe(200);
    expect((await owner.get("/activity?from=0")).status).toBe(200);
  });

  it("only lets the owner read activity, whatever the range", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Wedding/a.jpg", "a");
    await scan(owner, bucketId);
    const s = await owner.post("/shares", { bucket: bucketId, target: "Wedding/", kind: "user", email: "ananya@example.com", role: "editor", endsAt: Date.now() + DAY });
    const guest = new Client();
    await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Ananya Kar", password: "long-enough-pass" });
    const t = await owner.post("/tokens", { name: "backup-script", role: "editor", bucket: bucketId, prefix: "Wedding" });
    expect(t.data.token).toMatch(/^drey_/);
    const script = new Client({ authorization: `Bearer ${t.data.token}`, origin: "" });
    const stranger = new Client();
    for (const who of [guest, script, stranger]) {
      for (const path of [`/activity?from=${T}`, `/activity.csv?from=${T}`, "/activity?from=abc"]) {
        const r = await who.get(path);
        expect([401, 403], path).toContain(r.status);
      }
    }
  });
});
