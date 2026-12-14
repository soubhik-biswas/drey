import { describe, expect, it } from "vitest";
import { BACK_MARK, createBackStack, type BackResult } from "@/components/ui/back-stack";

type Entry = { state: unknown; url: string };

const page = (url: string): Entry => ({ state: { page: url }, url });

// A stand-in for a browser tab: its history, a router that hears about ordinary moves, and timers run by hand.
function tab(start: string[], guardOnTop = false) {
  const entries: Entry[] = start.map(page);
  if (guardOnTop) {
    const under = entries[entries.length - 1];
    entries.push({ state: { ...(under.state as object), [BACK_MARK]: under.url }, url: under.url });
  }
  let index = entries.length - 1;
  let refuse = false;
  const asked: number[] = [];
  const timers: { run: () => void; ms: number }[] = [];
  const heard: string[] = [];
  const results: BackResult[] = [];

  const write = (state: unknown, url?: string | URL | null): Entry => ({ state: structuredClone(state), url: url ? String(url) : entries[index].url });
  const stack = createBackStack({
    state: () => entries[index].state,
    url: () => entries[index].url,
    push: (state, url) => {
      if (refuse) throw new Error("too many entries");
      entries.splice(index + 1, entries.length, write(state, url));
      index += 1;
    },
    replace: (state, url) => void (entries[index] = write(state, url)),
    back: () => void asked.push(-1),
    later: (run, ms = 0) => void timers.push({ run, ms }),
  });

  function move(by: number) {
    if (index + by < 0 || index + by >= entries.length) return;
    index += by;
    const closes = stack.closes();
    const result = stack.pop();
    expect(closes).toBe(result === "closed");
    results.push(result);
    if (result === "pass") heard.push(entries[index].url);
  }

  function run(due: (ms: number) => boolean) {
    for (let at = timers.findIndex((t) => due(t.ms)); at >= 0; at = timers.findIndex((t) => due(t.ms))) timers.splice(at, 1)[0].run();
  }

  return {
    stack,
    heard,
    results,
    back: () => move(-1),
    forward: () => move(1),
    jump: move,
    // Lands the moves the stack asked for and runs what it left for the next moment.
    settle() {
      while (asked.length || timers.some((t) => t.ms === 0)) {
        const by = asked.shift();
        if (by) move(by);
        run((ms) => ms === 0);
      }
    },
    wait: () => run(() => true),
    visit: (url: string) => stack.push({ page: url }, url),
    rewrite: (state: unknown, url?: string) => stack.replace(state, url),
    refusePushes: () => void (refuse = true),
    here: () => entries[index].url,
    state: () => entries[index].state as Record<string, unknown> | null,
    list: () => entries.map((e) => e.url + ((e.state as Record<string, unknown> | null)?.[BACK_MARK] ? " (guard)" : "")),
    at: () => index,
  };
}

function thing(t: ReturnType<typeof tab>) {
  const item = { open: true, off: () => {} };
  const off = t.stack.open(() => {
    item.open = false;
    off();
  });
  item.off = () => {
    item.open = false;
    off();
  };
  return item;
}

describe("Back closes what is open", () => {
  it("puts one entry in for an open sheet and closes it on Back without leaving the page", () => {
    const t = tab(["/home", "/library"]);
    const sheet = thing(t);
    expect(t.list()).toEqual(["/home", "/library", "/library (guard)"]);

    t.back();
    t.settle();
    expect(sheet.open).toBe(false);
    expect(t.here()).toBe("/library");
    expect(t.results).toEqual(["closed"]);
    expect(t.heard).toEqual([]);
  });

  it("closes one thing per Back, newest first, with a single entry for all of them", () => {
    const t = tab(["/home", "/library"]);
    const selection = thing(t);
    const sheet = thing(t);
    expect(t.list()).toHaveLength(3);

    t.back();
    expect([selection.open, sheet.open]).toEqual([true, false]);
    t.settle();
    expect(t.list()).toEqual(["/home", "/library", "/library (guard)"]);
    expect(t.at()).toBe(2);

    t.back();
    t.settle();
    expect(selection.open).toBe(false);
    expect(t.here()).toBe("/library");
    expect(t.at()).toBe(1);

    t.back();
    expect(t.here()).toBe("/home");
    expect(t.results).toEqual(["closed", "closed", "pass"]);
  });

  it("uses the same entry again when something else opens", () => {
    const t = tab(["/library"]);
    thing(t).off();
    const second = thing(t);
    expect(t.list()).toEqual(["/library", "/library (guard)"]);

    t.back();
    expect(second.open).toBe(false);
    expect(t.here()).toBe("/library");
  });

  it("does nothing and leaves Back alone when the browser refuses a new entry", () => {
    const t = tab(["/home", "/library"]);
    t.refusePushes();
    const sheet = thing(t);
    t.back();
    expect(sheet.open).toBe(true);
    expect(t.here()).toBe("/home");
    expect(t.results).toEqual(["pass"]);
  });
});

describe("closing by hand, then going back", () => {
  it("leaves the page in one press", () => {
    const t = tab(["/home", "/library"]);
    thing(t).off();
    expect(t.list()).toHaveLength(3);

    t.back();
    t.settle();
    expect(t.here()).toBe("/home");
    expect(t.results).toEqual(["skipped", "pass"]);
    expect(t.heard).toEqual(["/home"]);
  });

  it("starts again after a Back that had nowhere to go", () => {
    const t = tab(["/library"]);
    thing(t).off();
    t.back();
    t.settle();
    expect(t.here()).toBe("/library");

    const sheet = thing(t);
    expect(t.at()).toBe(0);
    t.wait();
    expect(t.at()).toBe(1);
    t.back();
    expect(sheet.open).toBe(false);
  });

  it("waits for a Back it carried on before guarding something new", () => {
    const t = tab(["/home", "/library"]);
    thing(t).off();
    t.back();
    const sheet = thing(t);
    expect(t.here()).toBe("/library");
    expect(t.at()).toBe(1);

    t.settle();
    expect(t.list()).toEqual(["/home", "/home (guard)"]);
    t.back();
    expect(sheet.open).toBe(false);
    expect(t.here()).toBe("/home");
  });
});

describe("page changes while something is or was open", () => {
  it("adds no extra Back after a link is followed from an open sheet", () => {
    const t = tab(["/home", "/library"]);
    thing(t).off();
    t.visit("/library/goa");
    t.settle();
    expect(t.list()).toEqual(["/home", "/library", "/library (guard)", "/library/goa"]);

    t.back();
    t.settle();
    expect(t.here()).toBe("/library");
    t.back();
    t.settle();
    expect(t.here()).toBe("/home");
    expect(t.heard).toEqual(["/library", "/home"]);
  });

  it("guards the new page when the sheet stays open across the change", () => {
    const t = tab(["/library"]);
    const sheet = thing(t);
    t.visit("/library/goa");
    t.settle();
    expect(t.list()).toEqual(["/library", "/library (guard)", "/library/goa", "/library/goa (guard)"]);

    t.back();
    expect(sheet.open).toBe(false);
    expect(t.here()).toBe("/library/goa");
    expect(t.heard).toEqual([]);
  });

  it("never marks the new page as a guard, even when it copies the state it left", () => {
    const t = tab(["/library"]);
    thing(t).off();
    t.stack.push(t.state(), "/library/goa");
    expect(t.state()?.[BACK_MARK]).toBeUndefined();
  });

  it("treats the app bar's Back like the gesture: one step, and the router hears of one page", () => {
    const t = tab(["/home", "/library", "/library/goa"]);
    thing(t).off();
    t.back();
    t.settle();
    expect(t.here()).toBe("/library");
    expect(t.heard).toEqual(["/library"]);
  });

  it("keeps the router in step when a page change lands before a Back it carried on", () => {
    const t = tab(["/home", "/library"]);
    thing(t).off();
    t.back();
    t.visit("/tags");
    t.settle();
    expect(t.list()).toEqual(["/home", "/library", "/tags"]);
    expect(t.here()).toBe("/library");
    expect(t.heard).toEqual(["/library"]);
  });

  it("carries a Back on through a guard left on the page before", () => {
    const t = tab(["/home"]);
    thing(t).off();
    t.visit("/library");
    thing(t).off();
    expect(t.list()).toEqual(["/home", "/home (guard)", "/library", "/library (guard)"]);

    t.back();
    t.settle();
    expect(t.at()).toBe(1);
    expect(t.heard).toEqual(["/home"]);

    const sheet = thing(t);
    expect(t.list()).toHaveLength(4);
    t.back();
    expect(sheet.open).toBe(false);
    expect(t.at()).toBe(0);
  });

  it("leaves a jump further back through history to the page", () => {
    const t = tab(["/a", "/home", "/library"]);
    const sheet = thing(t);
    t.jump(-2);
    expect(t.here()).toBe("/home");
    expect(sheet.open).toBe(true);
    expect(t.results).toEqual(["pass"]);
    expect(t.heard).toEqual(["/home"]);
  });
});

describe("the address changing while something is open", () => {
  it("keeps the guard when the router rewrites the entry", () => {
    const t = tab(["/library"]);
    const sheet = thing(t);
    t.rewrite({ page: "/library", fresh: true });
    expect(t.state()).toEqual({ page: "/library", fresh: true, [BACK_MARK]: "/library" });

    t.back();
    expect(sheet.open).toBe(false);
  });

  it("gives the page under the guard the new address when Back closes", () => {
    const t = tab(["/home", "/library"]);
    thing(t);
    t.rewrite(null, "/library?sort=size");
    t.back();
    t.settle();
    expect(t.list()).toEqual(["/home", "/library?sort=size", "/library?sort=size (guard)"]);
    expect(t.at()).toBe(1);
    expect(t.heard).toEqual([]);
  });

  it("gives it the new address before leaving, when everything was closed by hand", () => {
    const t = tab(["/home", "/library"]);
    thing(t).off();
    t.rewrite({ page: "/library" }, "/library?sort=size");
    t.back();
    expect(t.here()).toBe("/library?sort=size");
    expect(t.state()).toEqual({ page: "/library" });
    t.settle();
    expect(t.here()).toBe("/home");
  });
});

describe("a guard found already in history", () => {
  it("is stepped over by the first Back after a reload", () => {
    const t = tab(["/home", "/library"], true);
    expect(t.stack.adopt()).toBe(true);
    t.back();
    t.settle();
    expect(t.here()).toBe("/home");
    expect(t.results).toEqual(["skipped", "pass"]);
  });

  it("is used again by the next thing to open after a reload", () => {
    const t = tab(["/home", "/library"], true);
    t.stack.adopt();
    const sheet = thing(t);
    expect(t.list()).toHaveLength(3);
    t.back();
    expect(sheet.open).toBe(false);
    expect(t.here()).toBe("/library");
  });

  it("is not a guard on a page that has none", () => {
    expect(tab(["/home", "/library"]).stack.adopt()).toBe(false);
  });

  it("still leaves in one press after Forward put the reader back on it", () => {
    const t = tab(["/home", "/library"]);
    thing(t);
    t.back();
    t.settle();
    t.forward();
    expect(t.heard).toEqual(["/library"]);

    t.back();
    t.settle();
    expect(t.here()).toBe("/home");
  });
});
