import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, errorText } from "@/client/api";
import { safeEntryPath } from "@/client/download";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api client errors", () => {
  it("turns a proxy's HTML error page into a readable message", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html><body>502 Bad Gateway</body></html>", { status: 502 })));
    const err = await api("/me").catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(502);
    expect(err.code).toBe("bad_gateway");
    expect(errorText(err)).toBe("Drey isn't answering right now. Try again in a moment.");
  });

  it("turns a dropped connection into a readable message", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    const err = await api("/me").catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(0);
    expect(err.code).toBe("network");
    expect(errorText(err)).toBe("Can't reach Drey right now. Check your connection and try again.");
  });

  it("keeps the server's own message for JSON errors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: { message: "That name is taken.", code: "exists" } }, { status: 409 })));
    const err = await api("/files", { body: {} }).catch((e) => e);
    expect(err.status).toBe(409);
    expect(err.code).toBe("exists");
    expect(err.message).toBe("That name is taken.");
  });

  it("returns parsed JSON and null for empty bodies", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true })));
    expect(await api("/me")).toEqual({ ok: true });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
    expect(await api("/me")).toBeNull();
  });
});

describe("download entry paths", () => {
  it("drops dot and empty segments so entries stay inside the target", () => {
    expect(safeEntryPath("../../etc/passwd", 0)).toBe("etc/passwd");
    expect(safeEntryPath("a/./b//c.txt", 0)).toBe("a/b/c.txt");
    expect(safeEntryPath("a\\..\\b.txt", 0)).toBe("a/b.txt");
    expect(safeEntryPath("Photos/2026/beach.jpg", 0)).toBe("Photos/2026/beach.jpg");
    expect(safeEntryPath("..", 4)).toBe("file 5");
  });
});
