import { distanceKm } from "./distance";
import { TOWNS } from "./towns-data";

export const TOWN_REACH_KM = 50;
export const TOWN_NEAR_KM = 10;

export type Town = { name: string; country: string; lat: number; lon: number };
export type TownMatch = { town: Town; km: number };

const KM_PER_DEGREE = 110;

let grid: TownIndex | null = null;
let regions: Intl.DisplayNames | null = null;

const row = (lat: number) => Math.floor(lat) + 90;
const column = (lon: number) => (((Math.floor(lon) + 180) % 360) + 360) % 360;
const cell = (r: number, c: number) => r * 360 + c;

export type TownIndex = Map<number, Town[]>;

export function indexTowns(text: string): TownIndex {
  const cells: TownIndex = new Map();
  let country = "";
  for (const line of text.split("\n")) {
    if (line.startsWith("=")) {
      country = line.slice(1);
      continue;
    }
    const [name, lat, lon] = line.split("\t");
    const town = { name, country, lat: Number(lat) / 1000, lon: Number(lon) / 1000 };
    const key = cell(row(town.lat), column(town.lon));
    const list = cells.get(key);
    if (list) list.push(town);
    else cells.set(key, [town]);
  }
  return cells;
}

export function nearestIn(cells: TownIndex, lat: number, lon: number): TownMatch | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const reach = TOWN_REACH_KM / KM_PER_DEGREE;
  // A degree of longitude shrinks towards the poles, so the search widens there, right round the globe if need be.
  const shrink = Math.cos((Math.min(89.9, Math.abs(lat) + reach) * Math.PI) / 180);
  const sideways = Math.min(180, reach / shrink);
  const west = Math.floor(lon - sideways);
  const columns = Math.min(360, Math.floor(lon + sideways) - west + 1);
  let best: TownMatch | null = null;
  for (let r = Math.max(0, row(lat - reach)); r <= Math.min(180, row(lat + reach)); r++) {
    for (let i = 0; i < columns; i++) {
      for (const town of cells.get(cell(r, column(west + i))) ?? []) {
        const km = distanceKm({ lat, lon }, town);
        if (km <= TOWN_REACH_KM && (!best || km < best.km)) best = { town, km };
      }
    }
  }
  return best;
}

// The list is read once, the first time a place needs a name.
export function nearestTown(lat: number, lon: number): TownMatch | null {
  return nearestIn((grid ??= indexTowns(TOWNS)), lat, lon);
}

export function countryName(code: string): string {
  try {
    regions ??= new Intl.DisplayNames(["en-GB"], { type: "region", style: "short" });
    return regions.of(code) ?? code;
  } catch {
    return code;
  }
}

export function townLabel({ town, km }: TownMatch): string {
  const country = countryName(town.country);
  const place = country === town.name ? town.name : `${town.name}, ${country}`;
  return km <= TOWN_NEAR_KM ? place : `Near ${place}`;
}

export function townName(lat: number, lon: number): string | null {
  const found = nearestTown(lat, lon);
  return found ? townLabel(found) : null;
}
