import { describe, expect, it } from "vitest";
import { noSavingWords, nothingToSave, saving, startingPlace } from "@/components/storage/store-choice";

const tiny = { ready: 0, archive: 0, freeze: 0 };
const wedding = { ready: 3.45, archive: 0.54, freeze: 0.15 };

describe("where Store for less starts", () => {
  it("keeps a file ready when moving it would save nothing", () => {
    expect(startingPlace(tiny, "ready")).toBe("ready");
    expect(startingPlace(tiny, null)).toBe("ready");
    expect(startingPlace(tiny, "other")).toBe("ready");
    expect(nothingToSave(tiny, "ready")).toBe(true);
  });

  it("keeps it ready when Archive would cost the same or more", () => {
    expect(startingPlace({ ready: 0.01, archive: 0.01, freeze: 0 }, "ready")).toBe("ready");
    expect(startingPlace({ ready: 0.01, archive: 0.02, freeze: 0.02 }, "ready")).toBe("ready");
    expect(nothingToSave({ ready: 0.01, archive: 0.02, freeze: 0.02 }, "ready")).toBe(true);
    expect(saving({ ready: 0.01, archive: 0.02, freeze: 0.02 }, "ready", "archive")).toBe(0);
  });

  it("suggests Archive when it really saves money, and never the slowest place", () => {
    expect(startingPlace(wedding, "ready")).toBe("archive");
    expect(startingPlace(wedding, null)).toBe("archive");
    expect(nothingToSave(wedding, "ready")).toBe(false);
    expect(saving(wedding, "ready", "archive")).toBe(2.91);
    expect(startingPlace({ ready: 0.01, archive: 0.01, freeze: 0 }, "ready")).not.toBe("freeze");
  });

  it("never picks a slower or dearer place for something already stored for less", () => {
    expect(startingPlace(wedding, "archive")).toBe("archive");
    expect(startingPlace(wedding, "freeze")).toBe("freeze");
    expect(nothingToSave(wedding, "archive")).toBe(false);
    expect(nothingToSave(tiny, "freeze")).toBe(false);
  });

  it("says in plain words that there is nothing to save, with the minimum charge", () => {
    const words = noSavingWords("about $0.00 a month", { archive: 90, freeze: 180 });
    expect(words).toContain("wouldn’t save anything");
    expect(words).toContain("about $0.00 a month");
    expect(words).toContain("at least 90 days");
    expect(words).toContain("at least 180");
    expect(words).toContain("kept ready");
  });
});
