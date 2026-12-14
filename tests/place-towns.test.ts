import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { townOrFolder, withFolder } from "@/lib/places";
import { TOWN_NEAR_KM, TOWN_REACH_KM, countryName, indexTowns, nearestIn, nearestTown, townLabel, townName } from "@/lib/towns";

describe("the nearest town to a spot", () => {
  it("finds the town a photo was taken in", () => {
    expect(townName(22.5726, 88.3639)).toBe("Kolkata, India");
    expect(townName(51.5074, -0.1278)).toBe("London, UK");
    expect(townName(15.5439, 73.7553)).toBe("Calangute, India");
    expect(townName(-33.8688, 151.2093)).toBe("Sydney, Australia");
  });

  it("says near when the town is some way off", () => {
    const beach = nearestTown(21.6667, 87.7)!;
    expect(beach.km).toBeGreaterThan(TOWN_NEAR_KM);
    expect(beach.km).toBeLessThanOrEqual(TOWN_REACH_KM);
    expect(townLabel(beach)).toBe("Near Contai, India");
  });

  it("gives no town in open sea, at the poles or for a spot that is not on the map", () => {
    expect(townName(-30, -140)).toBeNull();
    expect(townName(0, 0)).toBeNull();
    expect(townName(90, 0)).toBeNull();
    expect(townName(-90, 45)).toBeNull();
    expect(townName(Number.NaN, 10)).toBeNull();
    expect(townName(91, 10)).toBeNull();
    expect(townName(10, 181)).toBeNull();
  });

  it("reaches across the date line and round the far north", () => {
    const towns = indexTowns(["=FJ", "Eastside\t-16500\t179900", "=NO", "Northtown\t89800\t-170000"].join("\n"));
    expect(nearestIn(towns, -16.5, -179.9)?.town.name).toBe("Eastside");
    expect(nearestIn(towns, -16.5, 179.99)?.town.name).toBe("Eastside");
    expect(nearestIn(towns, -16.5, 180)?.town.name).toBe("Eastside");
    expect(nearestIn(towns, 89.9, 20)?.town.name).toBe("Northtown");
    expect(nearestIn(towns, -16.5, 178)).toBeNull();
  });

  it("stops looking past the cut-off and picks the closer of two", () => {
    const towns = indexTowns(["=IN", "Far\t10000\t10000", "Close\t10300\t10000"].join("\n"));
    expect(nearestIn(towns, 10.2, 10)?.town.name).toBe("Close");
    expect(nearestIn(towns, 10.05, 10)?.town.name).toBe("Far");
    expect(nearestIn(towns, 10 - (TOWN_REACH_KM + 2) / 111, 10)).toBeNull();
    expect(nearestIn(towns, 10 - (TOWN_REACH_KM - 2) / 111.4, 10)?.town).toMatchObject({ name: "Far", country: "IN" });
  });

  it("writes the town with its country, once", () => {
    const town = { name: "Kolkata", country: "IN", lat: 22.563, lon: 88.363 };
    expect(townLabel({ town, km: 1 })).toBe("Kolkata, India");
    expect(townLabel({ town, km: TOWN_NEAR_KM + 1 })).toBe("Near Kolkata, India");
    expect(townLabel({ town: { ...town, name: "Singapore", country: "SG" }, km: 2 })).toBe("Singapore");
    expect(countryName("GB")).toBe("UK");
    expect(countryName("HK")).toBe("Hong Kong");
    expect(countryName("??")).toBe("??");
  });
});

describe("what a place is called", () => {
  const spot = { lat: 22.573, lon: 88.364 };

  it("prefers the town, then the folder, then the spot on the map", () => {
    expect(townOrFolder("Kolkata, India", "04-groom-portraits", spot)).toEqual({ autoName: "Kolkata, India", autoFrom: "town" });
    expect(townOrFolder(null, "04-groom-portraits", spot)).toEqual({ autoName: "04-groom-portraits", autoFrom: "folder" });
    expect(townOrFolder(null, null, spot)).toEqual({ autoName: "Near 22.573° N, 88.364° E", autoFrom: "position" });
  });

  it("tells two places in one town apart by their folders", () => {
    expect(withFolder("Kolkata, India", "Howrah")).toBe("Kolkata, India · Howrah");
    expect(withFolder("Kolkata, India", "kolkata")).toBe("Kolkata, India");
    expect(withFolder("Kolkata, India", null)).toBe("Kolkata, India");
  });
});

describe("where the town list may be used", () => {
  it("stays on the server, out of anything sent to a browser", () => {
    const root = path.join(import.meta.dirname, "..", "src");
    const users: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.tsx?$/.test(entry.name) && /from "(@\/lib|\.)\/towns(-data)?"/.test(fs.readFileSync(full, "utf8"))) users.push(path.relative(root, full));
      }
    };
    walk(root);
    expect(users.sort()).toEqual(["lib/places.ts", "lib/towns.ts"]);
    const places = fs.readFileSync(path.join(root, "lib", "places.ts"), "utf8");
    expect(places).toContain('from "./db"');
    for (const dir of ["components", "client"]) {
      const browser: string[] = [];
      const scan = (d: string) => {
        for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
          const full = path.join(d, entry.name);
          if (entry.isDirectory()) scan(full);
          else if (/\.tsx?$/.test(entry.name) && /from "@\/lib\/places"/.test(fs.readFileSync(full, "utf8"))) browser.push(full);
        }
      };
      scan(path.join(root, dir));
      expect(browser).toEqual([]);
    }
  });
});
