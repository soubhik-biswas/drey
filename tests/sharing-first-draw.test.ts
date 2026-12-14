import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SharesView } from "@/app/(app)/(owner)/shares/SharesView";
import { PageClock } from "@/client/page-clock";
import { AccessSummarySeed, type AccessSummary } from "@/components/access/summary-store";
import type { FileRequest } from "@/components/requests/RequestManage";
import type { Share } from "@/components/ShareDialog";
import { groupShares, tabCounts, tabForAddress, tabInAddress, waitingRows } from "@/components/sharing/share-tabs";
import { originFrom } from "@/lib/config";

vi.mock("next/navigation", () => ({ usePathname: () => "/shares", useRouter: () => ({}), useSearchParams: () => new URLSearchParams() }));

const DAY = 86400_000;
const NOW = Date.UTC(2026, 11, 14, 4, 0);

const summary = (over: Partial<AccessSummary> = {}): AccessSummary => ({
  requests: 0,
  reports: 0,
  review: { everyDays: 90, doneAt: null, dueAt: null, due: false, snoozedUntil: null },
  ...over,
});

const seeded = (value: AccessSummary | null, child: ReactNode, clock = { timeZone: "Asia/Kolkata", now: NOW }) =>
  renderToStaticMarkup(createElement(PageClock, { value: clock, children: createElement(AccessSummarySeed, { value, children: child }) }));

const share = (id: number, status: string, endingSoon = false) => ({ id, status, endingSoon }) as Share;

describe("the Sharing tabs", () => {
  const shares = [share(1, "active"), share(2, "pending"), share(3, "ending", true), share(4, "paused"), share(5, "ended"), share(6, "stopped")];

  it("counts every tab from the lists that came with the page", () => {
    expect(tabCounts(shares, [{ status: "open" }, { status: "paused" }, { status: "ended" }, { status: "stopped" }])).toEqual({ active: 4, ending: 1, ended: 2, requests: 2 });
    expect(tabCounts([], [])).toEqual({ active: 0, ending: 0, ended: 0, requests: 0 });
  });

  it("files each share under the tab it is listed in", () => {
    const groups = groupShares(shares);
    expect(groups.active.map((s) => s.id)).toEqual([1, 2, 3, 4]);
    expect(groups.ending.map((s) => s.id)).toEqual([3]);
    expect(groups.ended.map((s) => s.id)).toEqual([5, 6]);
  });

  it("opens on the tab named in the address, so the first draw is already the right one", () => {
    expect(tabInAddress("requests")).toBe("requests");
    expect(tabInAddress("ending")).toBe("ending");
    expect(tabInAddress("ended")).toBeNull();
    expect(tabInAddress(null)).toBeNull();
    expect(tabForAddress("active", "requests")).toBe("requests");
    expect(tabForAddress("requests", null)).toBe("active");
    expect(tabForAddress("ended", null)).toBe("ended");
  });

  it("holds as many placeholder rows as the table will have", () => {
    expect(waitingRows(3)).toBe(3);
    expect(waitingRows(40)).toBe(12);
  });
});

describe("the Sharing page as the server draws it", () => {
  const full = (id: number, status: string, endingSoon = false): Share => ({
    id,
    bucketId: 1,
    bucketName: "family-drive",
    target: `Photos/Trip ${id}/`,
    targetType: "folder",
    targetName: `Trip ${id}`,
    kind: "link",
    role: "viewer",
    endsAt: NOW + 3 * DAY,
    createdAt: NOW - DAY,
    status,
    endingSoon,
    hasPassword: false,
    allowDownload: true,
    lastUsedAt: null,
    message: null,
    url: null,
    person: null,
  });
  const request = (id: number, status: string) => ({ id, status }) as FileRequest;
  const draw = (shares: Share[], requests: FileRequest[], access = summary()) => seeded(access, createElement(SharesView, { initialShares: shares, initialRequests: requests }));
  const tabCount = (html: string, label: string) => html.match(new RegExp(`${label}<span[^>]*>(\\d+)</span>`))?.[1];

  it("has every tab count, with no placeholder standing in for one", () => {
    const html = draw([full(1, "active"), full(2, "ending", true), full(3, "ended")], [request(1, "open"), request(2, "stopped")]);
    expect(tabCount(html, "Active")).toBe("2");
    expect(tabCount(html, "Ending this week")).toBe("1");
    expect(tabCount(html, "Ended")).toBe("1");
    expect(tabCount(html, "File requests")).toBe("1");
    expect(html).not.toContain("…");
  });

  it("keeps a row's place for each share until the browser can write the dates in its own time zone", () => {
    const html = draw([full(1, "active"), full(2, "active"), full(3, "ended")], []);
    expect(html.match(/min-h-\(--row-height\)/g)).toHaveLength(2);
    expect(html).not.toContain("Trip 1");
  });

  it("shows the empty list at once instead of a placeholder that then changes shape", () => {
    const html = draw([], []);
    expect(html).toContain("Nothing is shared right now");
    expect(html).not.toContain("min-h-(--row-height)");
  });

  it("has the banners above the tabs from the first draw", () => {
    const html = draw([], [], summary({ requests: 1 }));
    expect(html.indexOf("1 person asked for access")).toBeGreaterThan(-1);
    expect(html.indexOf("1 person asked for access")).toBeLessThan(html.indexOf("Ending this week"));
  });
});

describe("the Sharing page files", () => {
  const read = (name: string) => readFileSync(join(__dirname, "..", "src", "app", "(app)", "(owner)", "shares", name), "utf8");

  it("reads both lists on the server, after checking it is the owner", () => {
    const page = read("page.tsx");
    expect(page).not.toContain('"use client"');
    expect(page.indexOf("requirePageOwner()")).toBeGreaterThan(-1);
    expect(page.indexOf("requirePageOwner()")).toBeLessThan(page.indexOf("listShares("));
    expect(page).toContain("listRequests(");
  });

  it("shows the banners in the loading screen too, in the same place as on the page", () => {
    const order = (text: string, marks: string[]) => marks.map((m) => text.indexOf(m));
    const loading = order(read("loading.tsx").split("export default")[1], ["PageHeaderSkeleton", "<AccessInbox />", "TabsSkeleton"]);
    const page = order(read("SharesView.tsx").split("export function SharesView")[1], ["<PageHeader", "<AccessInbox />", "<Tabs<"]);
    for (const found of [loading, page]) {
      expect(found.every((i) => i > -1)).toBe(true);
      expect([...found].sort((a, b) => a - b)).toEqual(found);
    }
  });
});

describe("the address a page builds its links from", () => {
  const before = process.env.DREY_PUBLIC_URL;
  afterEach(() => {
    if (before === undefined) delete process.env.DREY_PUBLIC_URL;
    else process.env.DREY_PUBLIC_URL = before;
  });
  const headers = (sent: Record<string, string>) => (name: string) => sent[name] ?? null;
  const fallback = { host: "localhost:3000", proto: "http" };

  it("follows what the proxy in front passed on, then the host, then the fallback", () => {
    delete process.env.DREY_PUBLIC_URL;
    expect(originFrom(headers({ "x-forwarded-host": "files.example.com", "x-forwarded-proto": "https", host: "10.0.0.4:3000" }), fallback)).toBe("https://files.example.com");
    expect(originFrom(headers({ host: "drey.local:8080" }), fallback)).toBe("http://drey.local:8080");
    expect(originFrom(headers({}), fallback)).toBe("http://localhost:3000");
  });

  it("uses the set public address before anything the request says", () => {
    process.env.DREY_PUBLIC_URL = "https://drey.example.com/";
    expect(originFrom(headers({ "x-forwarded-host": "other.example.com", "x-forwarded-proto": "https" }), fallback)).toBe("https://drey.example.com");
  });
});
