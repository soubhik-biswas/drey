import { describe, expect, it } from "vitest";
import { extendBy, extendChoices, extendLabel } from "@/components/sharing/text";

const DAY = 86400_000;
const NOW = Date.UTC(2026, 11, 14, 12);

describe("giving a share or a request more time", () => {
  it("offers one day, a week and a month, each with the date it leads to", () => {
    const ends = NOW + DAY;
    const choices = extendChoices(ends, NOW);
    expect(choices.map((c) => c.days)).toEqual([1, 7, 30]);
    expect(choices.map((c) => c.endsAt)).toEqual([ends + DAY, ends + 7 * DAY, ends + 30 * DAY]);
    expect(choices[0].label).toMatch(/^\+1 day · to \d{1,2} \w{3} \d{4}$/);
    expect(choices[2].label).toMatch(/^\+30 days · to \d{1,2} \w{3} 2027$/);
  });

  it("counts from now when the end has already passed", () => {
    expect(extendBy(NOW - 10 * DAY, 7, NOW)).toBe(NOW + 7 * DAY);
    expect(extendBy(NOW + 2 * DAY, 7, NOW)).toBe(NOW + 9 * DAY);
  });

  it("says day or days", () => {
    expect(extendLabel(1)).toBe("+1 day");
    expect(extendLabel(7)).toBe("+7 days");
  });
});
