import { afterEach, describe, expect, it, vi } from "vitest";
import { duration } from "@/client/motion";
import { REMEMBERED, softImage } from "@/client/soft-image";

type Fake = {
  src: string;
  complete: boolean;
  style: { opacity: string };
  animate: ReturnType<typeof vi.fn>;
  addEventListener: (type: string, fn: (e: Event) => void, opts?: { once?: boolean }) => void;
  fire: (type: string) => void;
  heard: () => number;
};

function picture(src: string, complete = false): Fake {
  let heard: { type: string; fn: (e: Event) => void; once: boolean }[] = [];
  return {
    src,
    complete,
    style: { opacity: "" },
    animate: vi.fn(),
    addEventListener: (type, fn, opts) => void heard.push({ type, fn, once: !!opts?.once }),
    fire: (type) => {
      const now = heard.filter((h) => h.type === type);
      heard = heard.filter((h) => h.type !== type || !h.once);
      for (const h of now) h.fn({ type } as Event);
    },
    heard: () => heard.length,
  };
}

const run = (p: Fake) => softImage(p as unknown as HTMLImageElement);

describe("thumbnail fade-in", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("leaves a picture that is already loaded alone", () => {
    const p = picture("/thumb?key=ready", true);
    run(p);
    expect(p.style.opacity).toBe("");
    expect(p.heard()).toBe(0);
  });

  it("hides a loading picture and fades it in over the base duration", () => {
    const p = picture("/thumb?key=slow");
    run(p);
    expect(p.style.opacity).toBe("0");
    p.fire("load");
    expect(p.style.opacity).toBe("");
    expect(p.animate).toHaveBeenCalledWith([{ opacity: 0, offset: 0 }], { duration: duration.base * 1000, easing: "cubic-bezier(0.2,0.8,0.2,1)" });
  });

  it("names only where the fade starts, so a dimmed picture ends dimmed instead of snapping", () => {
    const p = picture("/thumb?key=dimmed");
    run(p);
    p.fire("load");
    const frames = p.animate.mock.calls[0][0] as Record<string, unknown>[];
    expect(frames).toHaveLength(1);
    expect(frames[0]).toEqual({ opacity: 0, offset: 0 });
  });

  it("uses the short duration when reduced motion is on", () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
    const p = picture("/thumb?key=calm");
    run(p);
    p.fire("load");
    expect(p.animate.mock.calls[0][1].duration).toBe(120);
  });

  it("fades once when the same picture is handed over twice", () => {
    const p = picture("/thumb?key=twice");
    run(p);
    run(p);
    p.fire("load");
    expect(p.animate).toHaveBeenCalledTimes(1);
  });

  it("listens once, so a later load of the same element does not fade again", () => {
    const p = picture("/thumb?key=once");
    run(p);
    p.fire("load");
    p.fire("load");
    expect(p.animate).toHaveBeenCalledTimes(1);
  });

  it("shows a picture seen earlier in the visit at once", () => {
    const first = picture("/thumb?key=again");
    run(first);
    first.fire("load");
    const second = picture("/thumb?key=again");
    run(second);
    expect(second.style.opacity).toBe("");
    expect(second.heard()).toBe(0);
  });

  it("un-hides a picture that fails to load without animating, and tries again next time", () => {
    const p = picture("/thumb?key=broken");
    run(p);
    p.fire("error");
    expect(p.style.opacity).toBe("");
    expect(p.animate).not.toHaveBeenCalled();
    run(p);
    expect(p.style.opacity).toBe("0");
  });

  it("starts its memory afresh once it holds too many pictures", () => {
    const early = picture("/thumb?key=early");
    run(early);
    early.fire("load");
    for (let i = 0; i < REMEMBERED; i++) {
      const p = picture(`/thumb?key=fill-${i}`);
      run(p);
      p.fire("load");
    }
    const back = picture("/thumb?key=early");
    run(back);
    expect(back.style.opacity).toBe("0");
  });

  it("ignores the unmount call", () => {
    expect(() => softImage(null)).not.toThrow();
  });
});
