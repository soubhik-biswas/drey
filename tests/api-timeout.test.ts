import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, READ_TIMEOUT } from "@/client/api";

// A server that never answers, but lets go when the request is aborted, as fetch does.
function hanging() {
  return vi.fn(
    (_url: string, init: RequestInit) =>
      new Promise<Response>((_, reject) => {
        if (init.signal?.aborted) return reject(new DOMException("aborted", "AbortError"));
        init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      }),
  );
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("api client waiting", () => {
  it("gives up on a read that hangs and says so plainly", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", hanging());
    const pending = api("/me").catch((e) => e);
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT);
    const err = await pending;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(0);
    expect(err.code).toBe("timeout");
    expect(err.message).toBe("Drey is taking too long to answer. Try again.");
  });

  it("lets a write run as long as it needs unless a limit is given", async () => {
    vi.useFakeTimers();
    const fetch = hanging();
    vi.stubGlobal("fetch", fetch);
    let settled = false;
    void api("/files/move", { body: {} }).finally(() => (settled = true)).catch(() => {});
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT * 10);
    expect(settled).toBe(false);
    const limited = api("/files/move", { body: {}, timeout: 5_000 }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await limited).code).toBe("timeout");
  });

  it("stops when the caller aborts, without calling it a lost connection", async () => {
    vi.stubGlobal("fetch", hanging());
    const ctrl = new AbortController();
    const pending = api("/me", { signal: ctrl.signal }).catch((e) => e);
    ctrl.abort();
    const err = await pending;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe("aborted");
  });

  it("stops at once when the signal was aborted before the call", async () => {
    vi.stubGlobal("fetch", hanging());
    const ctrl = new AbortController();
    ctrl.abort();
    expect((await api("/me", { signal: ctrl.signal }).catch((e) => e)).code).toBe("aborted");
  });

  it("clears its timer once the answer is in", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true })));
    expect(await api("/me")).toEqual({ ok: true });
    expect(vi.getTimerCount()).toBe(0);
  });
});
