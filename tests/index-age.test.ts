import { describe, expect, it } from "vitest";
import { indexAge } from "@/lib/index-age";

const HOUR = 3600_000;
const at = Date.UTC(2026, 11, 14, 9, 0);

describe("how fresh the index is", () => {
  it("says up to date only soon after a read", () => {
    expect(indexAge(at - 5 * 60_000, 6 * HOUR, at)).toMatchObject({ tone: "ok", state: "Up to date", showLastRead: true });
    expect(indexAge(at - HOUR, 6 * HOUR, at).state).toBe("Up to date");
    expect(indexAge(at - 20 * 60_000, 15 * 60_000, at).state).not.toBe("Up to date");
  });

  it("gives the age instead once the read is hours old", () => {
    const six = indexAge(at - 6 * HOUR + 5 * 60_000, 6 * HOUR, at);
    expect(six).toMatchObject({ tone: "ok", state: "Read 6 hours ago", note: "Reads again in 5 minutes", stale: false, showLastRead: false });
    expect(indexAge(at - 2 * HOUR, 6 * HOUR, at)).toMatchObject({ state: "Read 2 hours ago", note: "Reads again in 4 hours" });
    expect(indexAge(at - 6 * HOUR - 30_000, 6 * HOUR, at).note).toBe("The next read is due now");
  });

  it("warns once three reads have been missed", () => {
    expect(indexAge(at - 19 * HOUR, 6 * HOUR, at)).toMatchObject({ tone: "warn", state: "Out of date", stale: true, showLastRead: true });
    expect(indexAge(at - 18 * HOUR, 6 * HOUR, at).tone).toBe("ok");
  });

  it("does not promise a next read when reads on a timer are off", () => {
    const off = indexAge(at - 3 * 24 * HOUR, 0, at);
    expect(off).toMatchObject({ tone: "ok", state: "Read 3 days ago", stale: false });
    expect(off.note).toMatch(/only when you ask/);
    expect(indexAge(at - 10 * 60_000, 0, at).state).toBe("Up to date");
  });
});
