import { describe, expect, it } from "vitest";
import { openedText, usedText } from "@/components/access/used-text";

const NOW = Date.UTC(2026, 11, 14, 12);
const MINUTE = 60_000;
const DAY = 86400_000;

describe("how the access review says a link was used", () => {
  it("counts opens in plain words", () => {
    expect(openedText(1)).toBe("Opened once");
    expect(openedText(2)).toBe("Opened twice");
    expect(openedText(3)).toBe("Opened 3 times");
    expect(openedText(1204)).toBe("Opened 1,204 times");
  });

  it("says when a link was last opened", () => {
    const link = { kind: "link" as const, createdAt: NOW - 30 * DAY, lastUsedAt: NOW - 7 * MINUTE, opens: 1, unused: false };
    expect(usedText(link, NOW)).toBe("Opened once · last opened 7 minutes ago");
    expect(usedText({ ...link, opens: 3 }, NOW)).toBe("Opened 3 times · last opened 7 minutes ago");
  });

  it("flags a link nobody has opened for a long time, or ever", () => {
    const old = { kind: "link" as const, createdAt: Date.UTC(2026, 5, 1), lastUsedAt: Date.UTC(2026, 6, 4), opens: 5, unused: true };
    expect(usedText(old, NOW)).toBe("Opened 5 times · not opened since 4 Jul 2026");
    expect(usedText({ ...old, opens: 0, lastUsedAt: null }, NOW)).toBe("Never opened since 1 Jun 2026");
  });

  it("keeps the wording for people, who use a share rather than open a link", () => {
    const person = { kind: "person" as const, createdAt: Date.UTC(2026, 5, 1), lastUsedAt: NOW - 2 * DAY, unused: false };
    expect(usedText(person, NOW)).toBe("Last used 2 days ago");
    expect(usedText({ ...person, lastUsedAt: null }, NOW)).toBe("Never used since 1 Jun 2026");
  });
});
