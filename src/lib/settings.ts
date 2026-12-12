import { getMeta, setMeta } from "./db";
import { badRequest } from "./errors";

export const SEARCH_TYPES = ["pdf", "docx", "odf", "text", "sheets", "ocr"] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

export type Settings = {
  dreyName: string;
  timeZone: string;
  sessionDays: number;
  reminders: boolean;
  passkeys: { owner: boolean; guests: boolean };
  mail: { host: string; port: number; user: string; from: string; secure: boolean; hasPassword: boolean };
  addons: { search: boolean; searchPaused: boolean; searchTypes: SearchType[]; searchBuckets: number[] | null; posters: boolean };
};

function json<T>(key: string, fallback: T): T {
  try {
    const v = getMeta(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function installTimeZone(): string {
  return getMeta("time_zone") || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

export function getSettings(): Settings {
  const mail = json<{ host?: string; port?: number; user?: string; from?: string; secure?: boolean; password?: string }>("mail", {});
  return {
    dreyName: getMeta("drey_name") || "Drey",
    timeZone: installTimeZone(),
    sessionDays: Number(getMeta("session_days")) || 30,
    reminders: getMeta("reminders") !== "off",
    passkeys: { owner: getMeta("passkey_owner") === "on", guests: getMeta("passkey_guests") === "on" },
    mail: { host: mail.host ?? "", port: mail.port ?? 587, user: mail.user ?? "", from: mail.from ?? "", secure: !!mail.secure, hasPassword: !!mail.password },
    addons: {
      search: getMeta("addon_search") === "on",
      searchPaused: getMeta("addon_search_paused") === "on",
      searchTypes: json<SearchType[]>("addon_search_types", ["pdf", "docx", "odf", "text", "sheets"]),
      searchBuckets: json<number[] | null>("addon_search_buckets", null),
      posters: getMeta("addon_posters") !== "off",
    },
  };
}

export function mailSecretSealed(): { host?: string; port?: number; user?: string; from?: string; secure?: boolean; password?: string } {
  return json("mail", {});
}

export type SettingsPatch = {
  dreyName?: string;
  timeZone?: string;
  sessionDays?: number;
  reminders?: boolean;
  passkeys?: Partial<Settings["passkeys"]>;
  mail?: { host?: string; port?: number; user?: string; from?: string; secure?: boolean; password?: string | null };
  addons?: Partial<Settings["addons"]>;
};

function knownTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

// The old picker showed the first zone of its list when none was saved, and saving the form stored it by mistake.
const SAVED_BY_MISTAKE = "Africa/Abidjan";

export function timeZoneChosen(): boolean {
  const zone = getMeta("time_zone");
  return !!zone && (zone !== SAVED_BY_MISTAKE || getMeta("time_zone_confirmed") === "1");
}

// A zone reported by the owner's browser is taken only while none has been chosen.
export function adoptTimeZone(zone: string): boolean {
  if (timeZoneChosen() || !zone || !knownTimeZone(zone)) return false;
  setMeta("time_zone", zone);
  setMeta("time_zone_confirmed", "1");
  return true;
}

export function updateSettings(patch: SettingsPatch, sealPassword?: (plain: string) => string) {
  if (patch.dreyName !== undefined) {
    const name = patch.dreyName.trim();
    if (name) setMeta("drey_name", name.slice(0, 80));
  }
  if (patch.timeZone !== undefined) {
    if (!knownTimeZone(patch.timeZone)) throw badRequest("That time zone isn't known.");
    setMeta("time_zone", patch.timeZone);
    setMeta("time_zone_confirmed", "1");
  }
  if (patch.sessionDays !== undefined) {
    const d = Math.round(Number(patch.sessionDays));
    if (!(d >= 1 && d <= 365)) throw badRequest("Pick between 1 and 365 days.");
    setMeta("session_days", String(d));
  }
  if (patch.reminders !== undefined) setMeta("reminders", patch.reminders ? "on" : "off");
  if (patch.passkeys?.owner !== undefined) setMeta("passkey_owner", patch.passkeys.owner ? "on" : "off");
  if (patch.passkeys?.guests !== undefined) setMeta("passkey_guests", patch.passkeys.guests ? "on" : "off");
  if (patch.mail) {
    const current = mailSecretSealed();
    const next = { ...current };
    if (patch.mail.host !== undefined) next.host = patch.mail.host.trim();
    if (patch.mail.port !== undefined) next.port = Number(patch.mail.port) || 587;
    if (patch.mail.user !== undefined) next.user = patch.mail.user.trim();
    if (patch.mail.from !== undefined) next.from = patch.mail.from.trim();
    if (patch.mail.secure !== undefined) next.secure = !!patch.mail.secure;
    if (patch.mail.password === null) delete next.password;
    else if (patch.mail.password && sealPassword) next.password = sealPassword(patch.mail.password);
    setMeta("mail", JSON.stringify(next));
  }
  const a = patch.addons;
  if (a?.search !== undefined) setMeta("addon_search", a.search ? "on" : "off");
  if (a?.searchPaused !== undefined) setMeta("addon_search_paused", a.searchPaused ? "on" : "off");
  if (a?.searchTypes !== undefined) setMeta("addon_search_types", JSON.stringify(a.searchTypes.filter((t) => (SEARCH_TYPES as readonly string[]).includes(t))));
  if (a?.searchBuckets !== undefined) setMeta("addon_search_buckets", JSON.stringify(a.searchBuckets));
  if (a?.posters !== undefined) setMeta("addon_posters", a.posters ? "on" : "off");
  return getSettings();
}

export function formatInZone(ms: number): string {
  const tz = getSettings().timeZone;
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZoneName: "short" }).format(new Date(ms));
}
