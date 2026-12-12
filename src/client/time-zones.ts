const LOCALES = ["en-GB", "en-US", "en-IN", "en-AU"];

function zoneName(timeZone: string, style: "short" | "shortOffset" | "longGeneric", locale: string, at: number): string {
  return new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: style }).formatToParts(new Date(at)).find((p) => p.type === "timeZoneName")?.value ?? "";
}

export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

// "Asia/Kolkata" reads as "India time (IST)".
export function zoneLabel(timeZone: string, at = Date.now()): string {
  try {
    const shorts = LOCALES.map((l) => zoneName(timeZone, "short", l, at));
    const short = shorts.find((s) => !/^(GMT|UTC)[+-]/.test(s)) ?? shorts[0];
    const long = zoneName(timeZone, "longGeneric", "en-GB", at).replace(" Standard", "").replace(/ Time$/, " time");
    return !long || long.startsWith("GMT") ? short : `${long} (${short})`;
  } catch {
    return timeZone;
  }
}

export function zoneCity(timeZone: string): string {
  return (timeZone.split("/").pop() ?? timeZone).replace(/_/g, " ");
}

export function zoneOffset(timeZone: string, at = Date.now()): string {
  try {
    return zoneName(timeZone, "shortOffset", "en-GB", at);
  } catch {
    return "";
  }
}

export type ZoneGroup = { region: string; zones: string[] };

const REGION: Record<string, string> = { America: "Americas", Atlantic: "Atlantic Ocean", Indian: "Indian Ocean", Pacific: "Pacific Ocean", Arctic: "Arctic", Antarctica: "Antarctica" };

// Zones grouped by part of the world, narrowed by what was typed.
export function zoneGroups(zones: string[], query = ""): ZoneGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const groups = new Map<string, string[]>();
  for (const z of zones) {
    const head = z.includes("/") ? z.split("/")[0] : "Other";
    const region = REGION[head] ?? head;
    const text = `${z} ${region}`.replace(/[_/]/g, " ").toLowerCase();
    if (!words.every((w) => text.includes(w))) continue;
    groups.set(region, [...(groups.get(region) ?? []), z]);
  }
  return [...groups].map(([region, list]) => ({ region, zones: list })).sort((a, b) => a.region.localeCompare(b.region));
}
