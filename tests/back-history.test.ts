import { afterEach, describe, expect, it, vi } from "vitest";
import { BACK_MARK } from "@/components/ui/back-stack";

type Listener = { type: string; run: (e: { stopImmediatePropagation: () => void }) => void; capture: boolean };

// Just enough of a phone browser for the wiring: a history, events with capture first, and a scroll position.
function phone({ closeWatcher = false, touch = true, start = { page: "/library" } as unknown } = {}) {
  const entries = [
    { state: { page: "/home" } as unknown, url: "https://drey.test/home" },
    { state: start, url: "https://drey.test/library" },
  ];
  let index = 1;
  const listeners: Listener[] = [];
  const scrolls: number[] = [];
  const write = (state: unknown, url?: string | URL | null) => ({ state: structuredClone(state), url: url ? new URL(String(url), entries[index].url).href : entries[index].url });

  const win = {
    scrollY: 0,
    history: {
      scrollRestoration: "auto",
      get state() {
        return entries[index].state;
      },
      pushState(state: unknown, _unused: string, url?: string | URL | null) {
        entries.splice(index + 1, entries.length, write(state, url));
        index += 1;
      },
      replaceState(state: unknown, _unused: string, url?: string | URL | null) {
        entries[index] = write(state, url);
      },
      back: () => void setTimeout(() => go(-1), 0),
    },
    location: {
      get href() {
        return entries[index].url;
      },
    },
    matchMedia: () => ({ matches: touch }),
    addEventListener: (type: string, run: Listener["run"], options?: boolean | { capture?: boolean }) =>
      void listeners.push({ type, run, capture: options === true || (typeof options === "object" && !!options.capture) }),
    setTimeout: (run: () => void, ms?: number) => setTimeout(run, ms),
    scrollTo: ({ top }: { top: number }) => {
      win.scrollY = top;
      scrolls.push(top);
    },
    ...(closeWatcher ? { CloseWatcher: class {} } : {}),
  };

  function fire(type: string) {
    let stopped = false;
    const event = { stopImmediatePropagation: () => void (stopped = true) };
    for (const l of [...listeners.filter((x) => x.capture), ...listeners.filter((x) => !x.capture)]) if (l.type === type && !stopped) l.run(event);
  }

  function go(by: number, restoredTo?: number) {
    if (index + by < 0 || index + by >= entries.length) return;
    index += by;
    if (restoredTo !== undefined) win.scrollY = restoredTo;
    fire("popstate");
  }

  const heard: string[] = [];
  win.addEventListener("popstate", () => void heard.push(win.location.href));

  return {
    win,
    heard,
    scrolls,
    go,
    scroll(y: number) {
      win.scrollY = y;
      fire("scroll");
    },
    urls: () => entries.map((e) => e.url.replace("https://drey.test", "")),
    here: () => index,
    state: () => entries[index].state as Record<string, unknown> | null,
  };
}

async function load(p: ReturnType<typeof phone>) {
  vi.resetModules();
  vi.stubGlobal("window", p.win);
  return import("@/components/ui/back-history");
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Back on a phone browser that cannot be asked to close things", () => {
  it("is only used on touch browsers without CloseWatcher", async () => {
    expect((await load(phone())).backNeedsHistory()).toBe(true);
    expect((await load(phone({ closeWatcher: true }))).backNeedsHistory()).toBe(false);
    expect((await load(phone({ touch: false }))).backNeedsHistory()).toBe(false);
  });

  it("closes the sheet, keeps the router out of it and keeps the reader's place", async () => {
    vi.useFakeTimers();
    const p = phone();
    const { backStack } = await load(p);
    let open = true;
    backStack().open(() => void (open = false));
    expect(p.urls()).toEqual(["/home", "/library", "/library"]);

    p.scroll(900);
    p.go(-1, 120);
    expect(open).toBe(false);
    expect(p.heard).toEqual([]);
    expect(p.win.scrollY).toBe(900);
    expect(p.win.history.scrollRestoration).toBe("manual");

    p.win.scrollY = 120;
    vi.runAllTimers();
    expect(p.win.scrollY).toBe(900);
    expect(p.win.history.scrollRestoration).toBe("auto");
    expect(p.here()).toBe(1);
  });

  it("lets an ordinary Back reach the router and carries on a Back after a sheet closed by hand", async () => {
    vi.useFakeTimers();
    const p = phone();
    const { backStack } = await load(p);
    backStack().open(() => {})();

    p.go(-1);
    expect(p.heard).toEqual([]);
    vi.runAllTimers();
    expect(p.heard).toEqual(["https://drey.test/home"]);
    expect(p.scrolls).toEqual([]);
    expect(p.win.history.scrollRestoration).toBe("auto");
  });

  it("keeps the page's own history writes working, and the guard through them", async () => {
    vi.useFakeTimers();
    const p = phone();
    const { backStack } = await load(p);
    backStack();
    p.win.history.replaceState({ page: "/library" }, "", "?sort=size");
    expect(p.urls()).toEqual(["/home", "/library?sort=size"]);
    expect(p.state()).toEqual({ page: "/library" });

    backStack().open(() => {});
    p.win.history.replaceState({ page: "/library" }, "", "?sort=name");
    expect(p.state()?.[BACK_MARK]).toBe("https://drey.test/library?sort=size");

    p.win.history.pushState({ page: "/tags" }, "", "/tags");
    expect(p.urls()).toEqual(["/home", "/library?sort=size", "/library?sort=name", "/tags"]);
    expect(p.state()).toEqual({ page: "/tags" });

    vi.runAllTimers();
    expect(p.urls()).toEqual(["/home", "/library?sort=size", "/library?sort=name", "/tags", "/tags"]);
  });

  it("picks up a guard that a reload left on top", async () => {
    vi.useFakeTimers();
    const p = phone({ start: { page: "/library", [BACK_MARK]: "https://drey.test/home" } });
    await load(p);
    p.go(-1);
    expect(p.heard).toEqual([]);
  });

  it("wraps history once, however often it is asked for", async () => {
    const p = phone();
    const { backStack } = await load(p);
    const first = backStack();
    const wrapped = p.win.history.pushState;
    expect(backStack()).toBe(first);
    expect(p.win.history.pushState).toBe(wrapped);
  });
});
