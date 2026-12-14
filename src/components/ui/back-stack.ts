export const BACK_MARK = "dreyBackGuard";

type Address = string | URL | null;

export type BackPort = {
  state: () => unknown;
  url: () => string;
  push: (state: unknown, url?: Address) => void;
  replace: (state: unknown, url?: Address) => void;
  back: () => void;
  later: (run: () => void, ms?: number) => void;
};

// closed: Back closed something. skipped: a step the page must not hear about. pass: an ordinary Back or Forward.
export type BackResult = "closed" | "skipped" | "pass";

export type BackStack = ReturnType<typeof createBackStack>;

// How long a Back we asked for may take to land before we stop waiting for it.
const LANDING_MS = 600;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// A guard carries the address of the page under it, which is how a later Back knows it landed there.
function underOf(state: unknown) {
  const under = isRecord(state) ? state[BACK_MARK] : null;
  return typeof under === "string" ? under : null;
}

const withMark = (state: unknown, under: string) => ({ ...(isRecord(state) ? state : {}), [BACK_MARK]: under });

function withoutMark(state: unknown) {
  if (underOf(state) === null) return state;
  const rest = { ...(state as Record<string, unknown>) };
  delete rest[BACK_MARK];
  return rest;
}

// One extra history entry, the guard, stands in for everything open: Back lands on the same page under it and the
// newest thing closes. Closing by hand never goes back by itself, since that could undo a page change made just after.
export function createBackStack(port: BackPort) {
  const open: { close: () => void }[] = [];
  let guard: { state: unknown; url: string; under: string } | null = null;
  let awaited: object | null = null;

  function arm() {
    if (guard || awaited || !open.length) return;
    const under = port.url();
    // Safari refuses more than 100 new entries in 30 seconds; Back then leaves the page as it used to.
    try {
      port.push(withMark(port.state(), under));
    } catch {
      return;
    }
    guard = { state: port.state(), url: under, under };
  }

  // True on a guard entry, however it was reached: a reload, Back from a later page, or Forward.
  function adopt() {
    const state = port.state();
    const under = underOf(state);
    if (under === null) return false;
    guard = { state, url: port.url(), under };
    return true;
  }

  function stepBack() {
    const mine = (awaited = {});
    port.back();
    // At the start of history Back goes nowhere and never reports in.
    port.later(() => {
      if (awaited !== mine) return;
      awaited = null;
      arm();
    }, LANDING_MS);
  }

  return {
    adopt,

    open(close: () => void) {
      const item = { close };
      open.push(item);
      arm();
      return () => {
        const at = open.indexOf(item);
        if (at >= 0) open.splice(at, 1);
      };
    },

    closes: () => !!guard && !awaited && open.length > 0 && underOf(port.state()) === null && port.url() === guard.under,

    pop(): BackResult {
      if (awaited) {
        awaited = null;
        if (!adopt()) port.later(arm);
        return "pass";
      }
      if (adopt() || !guard) return "pass";
      const was = guard;
      guard = null;
      // Anywhere but the page under the guard is a jump through history, which belongs to the page.
      if (port.url() !== was.under) {
        port.later(arm);
        return "pass";
      }
      // The address changed while the guard was up (a sort, a filter), so the page under it takes the new one.
      if (was.url !== was.under) port.replace(withoutMark(was.state), was.url);
      const top = open.pop();
      if (!top) {
        // Everything was closed by hand, so this Back was meant for the page: carry it on.
        stepBack();
        return "skipped";
      }
      top.close();
      port.later(arm);
      return "closed";
    },

    // A new page goes on top of the guard, which stays behind as that page's own entry.
    push(state: unknown, url?: Address) {
      if (!guard) return port.push(state, url);
      guard = null;
      port.push(withoutMark(state), url);
      port.later(arm);
    },

    replace(state: unknown, url?: Address) {
      if (!guard) return port.replace(state, url);
      port.replace(withMark(state, guard.under), url);
      guard.state = port.state();
      guard.url = port.url();
    },
  };
}
