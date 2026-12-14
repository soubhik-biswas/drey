import { describe, expect, it } from "vitest";
import { greeting, momentIn, momentOf } from "@/client/greeting";

const at = (iso: string) => momentOf(new Date(iso));
const say = (iso: string) => {
  const g = greeting(at(iso));
  return `${g.before}Ritika${g.after}`;
};

describe("the greeting on Home", () => {
  it("fits the time of day", () => {
    expect(["Up late, Ritika?", "Still up, Ritika?", "Burning the midnight oil, Ritika?"]).toContain(say("2026-12-16T02:10:00"));
    expect(["Early start, Ritika", "Up with the birds, Ritika", "Good morning, Ritika"]).toContain(say("2026-12-16T06:30:00"));
    expect(["Good morning, Ritika", "Morning, Ritika", "Hello, Ritika"]).toContain(say("2026-12-16T09:00:00"));
    expect(["Good afternoon, Ritika", "Hello again, Ritika", "Hope the day is going well, Ritika"]).toContain(say("2026-12-16T15:00:00"));
    expect(["Good evening, Ritika", "Evening, Ritika", "Welcome back, Ritika"]).toContain(say("2026-12-16T20:00:00"));
  });

  it("stays the same through one part of a day and changes over a week", () => {
    expect(say("2026-12-16T08:05:00")).toBe(say("2026-12-16T11:55:00"));
    const week = new Set(Array.from({ length: 7 }, (_, i) => say(`2026-12-${14 + i}T09:00:00`)));
    expect(week.size).toBeGreaterThan(2);
  });

  it("names the day on a Monday, a Friday or a weekend at some point, never at night", () => {
    const mondays = ["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"].map((d) => say(`${d}T09:00:00`));
    expect(mondays).toContain("Happy Monday, Ritika");
    const nights = ["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"].map((d) => say(`${d}T23:30:00`));
    expect(nights.some((t) => t.startsWith("Happy"))).toBe(false);
    const wednesdays = ["2026-12-02", "2026-12-09", "2026-12-16", "2026-12-23"].map((d) => say(`${d}T09:00:00`));
    expect(wednesdays.some((t) => t.startsWith("Happy"))).toBe(false);
  });

  it("reads the hour and the day in the chosen time zone", () => {
    const now = new Date("2026-12-13T20:30:00Z");
    expect(momentIn("Asia/Kolkata", now)).toMatchObject({ hour: 2, weekday: 1 });
    expect(momentIn("America/New_York", now)).toMatchObject({ hour: 15, weekday: 0 });
    expect(momentIn("Not/AZone", now)).toEqual(momentOf(now));
  });
});
