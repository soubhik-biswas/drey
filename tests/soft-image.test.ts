import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { softImage } from "@/client/soft-image";

type Fake = {
  src: string;
  complete: boolean;
  style: { opacity: string };
  animate: ReturnType<typeof vi.fn>;
  addEventListener: (type: string, fn: (e: Event) => void) => void;
  fire: (type: string) => void;
};

function picture(src: string, complete = false): Fake {
  const heard = new Map<string, (e: Event) => void>();
  return {
    src,
    complete,
    style: { opacity: "" },
    animate: vi.fn(),
    addEventListener: (type, fn) => void heard.set(type, fn),
    fire: (type) => heard.get(type)?.({ type } as Event),
  };
}

const run = (p: Fake) => softImage(p as unknown as HTMLImageElement);

describe("thumbnail fade-in", () => {
  let tokens: Record<string, string>;
  beforeEach(() => {
    tokens = { "--duration-base": " 200ms", "--ease-drey": " cubic-bezier(.2,.8,.2,1)" };
    vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: (name: string) => tokens[name] ?? "" }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("leaves a picture that is already loaded alone", () => {
    const p = picture("/thumb?key=ready", true);
    run(p);
    expect(p.style.opacity).toBe("");
    p.fire("load");
    expect(p.animate).not.toHaveBeenCalled();
  });

  it("hides a loading picture and fades it in over the base duration", () => {
    const p = picture("/thumb?key=slow");
    run(p);
    expect(p.style.opacity).toBe("0");
    p.fire("load");
    expect(p.style.opacity).toBe("");
    expect(p.animate).toHaveBeenCalledWith({ opacity: [0, 1] }, { duration: 200, easing: "cubic-bezier(.2,.8,.2,1)" });
  });

  it("uses the shorter duration set for reduced motion", () => {
    tokens["--duration-base"] = "120ms";
    const p = picture("/thumb?key=calm");
    run(p);
    p.fire("load");
    expect(p.animate.mock.calls[0][1].duration).toBe(120);
  });

  it("shows a picture seen earlier in the visit at once", () => {
    const first = picture("/thumb?key=again");
    run(first);
    first.fire("load");
    const second = picture("/thumb?key=again");
    run(second);
    expect(second.style.opacity).toBe("");
    second.fire("load");
    expect(second.animate).not.toHaveBeenCalled();
  });

  it("un-hides a picture that fails to load without animating", () => {
    const p = picture("/thumb?key=broken");
    run(p);
    p.fire("error");
    expect(p.style.opacity).toBe("");
    expect(p.animate).not.toHaveBeenCalled();
  });

  it("ignores the unmount call", () => {
    expect(() => softImage(null)).not.toThrow();
  });
});
