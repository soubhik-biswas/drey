import { afterEach, describe, expect, it, vi } from "vitest";
import { jumpTo } from "@/client/hash";

const target = () => ({ scrollIntoView: vi.fn() });

describe("gliding to a section of the page", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("glides when motion is welcome", () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
    const el = target();
    jumpTo(el as unknown as Element);
    expect(el.scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });
  });

  it("goes there at once when reduced motion is on", () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
    const el = target();
    jumpTo(el as unknown as Element);
    expect(el.scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "auto" });
  });

  it("does nothing when the section is not on the page", () => {
    expect(() => jumpTo(null)).not.toThrow();
  });
});
