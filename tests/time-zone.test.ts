import { beforeEach, describe, expect, it } from "vitest";
import { Client, freshEnv, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { timeZoneChosen } from "@/lib/settings";
import { setMeta } from "@/lib/db";
import { partOfDay } from "@/client/format";
import { zoneCity, zoneGroups, zoneLabel } from "@/client/time-zones";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

const WINTER = Date.UTC(2026, 11, 12, 10);
const SUMMER = Date.UTC(2026, 6, 12, 10);
const owner = { name: "Ritika Sen", email: "ritika@example.com", password: "correct-horse-staple", dreyName: "Sen Home" };

describe("the time zone a new Drey starts with", () => {
  it("takes the zone the owner's browser reports during setup", async () => {
    const c = new Client();
    expect((await c.post("/setup/owner", { ...owner, timeZone: "Asia/Kolkata" })).status).toBe(200);
    expect(timeZoneChosen()).toBe(true);
    expect((await c.get("/settings")).data.settings.timeZone).toBe("Asia/Kolkata");
  });

  it("still finishes setup when the browser reports nothing usable", async () => {
    const c = new Client();
    expect((await c.post("/setup/owner", { ...owner, timeZone: "Mars/Olympus" })).status).toBe(200);
    expect(timeZoneChosen()).toBe(false);
  });
});

describe("a Drey set up before it asked for a time zone", () => {
  it("adopts the owner's zone once and never replaces a zone that was chosen", async () => {
    const { owner: c } = await setupOwner(fake);
    expect(timeZoneChosen()).toBe(false);
    expect((await c.post("/settings/time-zone/adopt", { timeZone: "Mars/Olympus" })).data.adopted).toBe(false);
    expect((await c.post("/settings/time-zone/adopt", { timeZone: "Asia/Kolkata" })).data).toEqual({ adopted: true, timeZone: "Asia/Kolkata" });
    expect((await c.post("/settings/time-zone/adopt", { timeZone: "Europe/Paris" })).data).toEqual({ adopted: false, timeZone: "Asia/Kolkata" });
    expect((await c.patch("/settings", { timeZone: "Asia/Tokyo" })).status).toBe(200);
    expect((await c.post("/settings/time-zone/adopt", { timeZone: "Asia/Kolkata" })).data).toEqual({ adopted: false, timeZone: "Asia/Tokyo" });
  });

  it("re-checks a zone the old list saved by mistake, once", async () => {
    const { owner: c } = await setupOwner(fake);
    setMeta("time_zone", "Africa/Abidjan");
    expect(timeZoneChosen()).toBe(false);
    expect((await c.post("/settings/time-zone/adopt", { timeZone: "Asia/Kolkata" })).data).toEqual({ adopted: true, timeZone: "Asia/Kolkata" });
    expect((await c.patch("/settings", { timeZone: "Africa/Abidjan" })).status).toBe(200);
    expect((await c.post("/settings/time-zone/adopt", { timeZone: "Asia/Kolkata" })).data).toEqual({ adopted: false, timeZone: "Africa/Abidjan" });
  });

  it("is only for the owner", async () => {
    await setupOwner(fake);
    expect((await new Client().post("/settings/time-zone/adopt", { timeZone: "Asia/Kolkata" })).status).not.toBe(200);
    expect(timeZoneChosen()).toBe(false);
  });
});

describe("naming a time zone in plain words", () => {
  it("says the place and the short name people know", () => {
    expect(zoneLabel("Asia/Kolkata", WINTER)).toBe("India time (IST)");
    expect(zoneLabel("Asia/Calcutta", WINTER)).toBe("India time (IST)");
    expect(zoneLabel("Europe/Paris", WINTER)).toBe("Central European time (CET)");
    expect(zoneLabel("Europe/Paris", SUMMER)).toBe("Central European time (CEST)");
    expect(zoneLabel("America/New_York", WINTER)).toBe("Eastern time (EST)");
    expect(zoneLabel("Asia/Kathmandu", WINTER)).toBe("Nepal time (GMT+5:45)");
    expect(zoneLabel("UTC", WINTER)).toBe("UTC");
    expect(zoneLabel("Mars/Olympus", WINTER)).toBe("Mars/Olympus");
    expect(zoneCity("America/Argentina/Buenos_Aires")).toBe("Buenos Aires");
  });

  it("groups zones by part of the world and narrows them by what is typed", () => {
    const zones = ["Asia/Kolkata", "Asia/Tokyo", "America/New_York", "Europe/Paris", "UTC"];
    expect(zoneGroups(zones).map((g) => g.region)).toEqual(["Americas", "Asia", "Europe", "Other"]);
    expect(zoneGroups(zones, "kol")).toEqual([{ region: "Asia", zones: ["Asia/Kolkata"] }]);
    expect(zoneGroups(zones, "new york")).toEqual([{ region: "Americas", zones: ["America/New_York"] }]);
    expect(zoneGroups(zones, "asia").flatMap((g) => g.zones)).toEqual(["Asia/Kolkata", "Asia/Tokyo"]);
    expect(zoneGroups(zones, "atlantis")).toEqual([]);
  });
});

describe("the greeting on Home", () => {
  it("follows the hour on the viewer's clock", () => {
    expect([0, 5, 11].map(partOfDay)).toEqual(["morning", "morning", "morning"]);
    expect([12, 17].map(partOfDay)).toEqual(["afternoon", "afternoon"]);
    expect([18, 23].map(partOfDay)).toEqual(["evening", "evening"]);
  });
});
