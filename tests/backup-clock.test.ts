import { describe, expect, it } from "vitest";
import { backupDue, nextBackupAt, type BackupClock } from "@/lib/backup-clock";

const HOUR = 3600_000;
const utc = (y: number, m: number, d: number, h = 0, min = 0) => Date.UTC(y, m - 1, d, h, min);
const clock = (timeZone: string, hour: number, lastAt: number | null = null): BackupClock => ({ nightly: true, hour, timeZone, lastAt });

describe("nightly backup clock", () => {
  it("runs at the chosen hour in India, not at that hour in UTC", () => {
    const c = clock("Asia/Kolkata", 2, utc(2026, 12, 13, 20, 30));
    const next = nextBackupAt(c, utc(2026, 12, 14, 2, 0));
    expect(next).toBe(utc(2026, 12, 14, 20, 30));
    expect(backupDue(c, next! - 1)).toBe(false);
    expect(backupDue(c, next!)).toBe(true);
    expect(backupDue({ ...c, lastAt: next! + 20_000 }, next! + 6 * HOUR)).toBe(false);
  });

  it("runs at the chosen hour in a zone behind UTC", () => {
    const c = clock("America/Los_Angeles", 2, utc(2026, 12, 13, 10, 0));
    expect(nextBackupAt(c, utc(2026, 12, 13, 18, 0))).toBe(utc(2026, 12, 14, 10, 0));
  });

  it("runs once, an hour late, on the night the clocks skip the chosen hour", () => {
    const c = clock("America/New_York", 2, utc(2026, 3, 7, 7, 0));
    const next = nextBackupAt(c, utc(2026, 3, 8, 3, 0));
    expect(next).toBe(utc(2026, 3, 8, 7, 0));
    expect(backupDue({ ...c, lastAt: next }, next! + 2 * HOUR)).toBe(false);
    expect(nextBackupAt({ ...c, lastAt: next }, next! + 1)).toBe(utc(2026, 3, 9, 6, 0));
  });

  it("runs once on the night the clocks repeat the chosen hour", () => {
    const c = clock("America/New_York", 1, utc(2026, 10, 31, 5, 0));
    const first = nextBackupAt(c, utc(2026, 11, 1, 3, 0));
    expect(first).toBe(utc(2026, 11, 1, 5, 0));
    const ran = { ...c, lastAt: first };
    expect(backupDue(ran, utc(2026, 11, 1, 6, 0))).toBe(false);
    expect(backupDue(ran, utc(2026, 11, 1, 6, 30))).toBe(false);
    expect(nextBackupAt(ran, first! + 1)).toBe(utc(2026, 11, 2, 6, 0));
  });

  it("follows a change of time zone from the next run on", () => {
    const last = utc(2026, 12, 14, 2, 0);
    expect(nextBackupAt(clock("UTC", 2, last), utc(2026, 12, 14, 3, 0))).toBe(utc(2026, 12, 15, 2, 0));
    expect(nextBackupAt(clock("Asia/Kolkata", 2, last), utc(2026, 12, 14, 3, 0))).toBe(utc(2026, 12, 14, 20, 30));
  });

  it("never skips a night: a late start still makes that day's backup", () => {
    const c = clock("Asia/Kolkata", 2, utc(2026, 12, 12, 20, 30));
    const late = utc(2026, 12, 14, 9, 0);
    expect(backupDue(c, late)).toBe(true);
    expect(nextBackupAt(c, late)).toBe(late);
  });

  it("handles zones a quarter hour off the hour", () => {
    expect(nextBackupAt(clock("Asia/Kathmandu", 3, utc(2026, 12, 13, 21, 15)), utc(2026, 12, 14, 0, 0))).toBe(utc(2026, 12, 14, 21, 15));
  });

  it("has nothing planned while nightly backups are off", () => {
    const off = { ...clock("UTC", 2), nightly: false };
    expect(backupDue(off, utc(2026, 12, 14, 5, 0))).toBe(false);
    expect(nextBackupAt(off, utc(2026, 12, 14, 5, 0))).toBeNull();
  });
});
