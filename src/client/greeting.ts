export type GreetingMoment = { hour: number; weekday: number; day: number };
export type Greeting = { before: string; after: string };

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const HAPPY_DAYS = new Set([0, 1, 5, 6]);

const line = (before: string, after = ""): Greeting => ({ before, after });

const NIGHT = [line("Up late, ", "?"), line("Still up, ", "?"), line("Burning the midnight oil, ", "?")];
const EARLY = [line("Early start, "), line("Up with the birds, "), line("Good morning, ")];
const MORNING = [line("Good morning, "), line("Morning, "), line("Hello, ")];
const AFTERNOON = [line("Good afternoon, "), line("Hello again, "), line("Hope the day is going well, ")];
const EVENING = [line("Good evening, "), line("Evening, "), line("Welcome back, ")];

function slotOf(hour: number): { lines: Greeting[]; daytime: boolean; n: number } {
  if (hour >= 23 || hour < 5) return { lines: NIGHT, daytime: false, n: 0 };
  if (hour < 8) return { lines: EARLY, daytime: true, n: 1 };
  if (hour < 12) return { lines: MORNING, daytime: true, n: 2 };
  if (hour < 18) return { lines: AFTERNOON, daytime: true, n: 3 };
  return { lines: EVENING, daytime: false, n: 4 };
}

// The same line all through one part of one day, so it does not change on every visit.
export function greeting(m: GreetingMoment): Greeting {
  const slot = slotOf(m.hour);
  const lines = slot.daytime && HAPPY_DAYS.has(m.weekday) ? [line(`Happy ${DAY_NAMES[m.weekday]}, `), ...slot.lines] : slot.lines;
  return lines[(m.day + slot.n) % lines.length];
}

const dayNumber = (year: number, month: number, date: number) => year * 372 + month * 31 + date;

export function momentOf(d: Date): GreetingMoment {
  return { hour: d.getHours(), weekday: d.getDay(), day: dayNumber(d.getFullYear(), d.getMonth() + 1, d.getDate()) };
}

export function momentIn(timeZone: string, now = new Date()): GreetingMoment {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "numeric", hourCycle: "h23", weekday: "long", year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    const weekday = DAY_NAMES.indexOf(get("weekday"));
    if (weekday < 0) return momentOf(now);
    return { hour: Number(get("hour")), weekday, day: dayNumber(Number(get("year")), Number(get("month")), Number(get("day"))) };
  } catch {
    return momentOf(now);
  }
}
