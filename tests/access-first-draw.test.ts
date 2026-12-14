import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PageClock, usePageClock, usePageLive } from "@/client/page-clock";
import { AccessInbox } from "@/components/access/AccessInbox";
import { AccessTabs } from "@/components/access/AccessTabs";
import { AccessSummarySeed, setAccessSummary, useAccessSummaryValue, type AccessSummary } from "@/components/access/summary-store";

vi.mock("next/navigation", () => ({ usePathname: () => "/access/requests", useRouter: () => ({}), useSearchParams: () => new URLSearchParams() }));

const DAY = 86400_000;
const DONE = Date.UTC(2026, 10, 3, 19, 30);
const NOW = Date.UTC(2026, 11, 14, 4, 0);

const summary = (over: Partial<AccessSummary> = {}): AccessSummary => ({
  requests: 0,
  reports: 0,
  review: { everyDays: 90, doneAt: null, dueAt: null, due: false, snoozedUntil: null },
  ...over,
});

const seeded = (value: AccessSummary | null, child: ReactNode, clock = { timeZone: "Asia/Kolkata", now: NOW }) =>
  renderToStaticMarkup(createElement(PageClock, { value: clock, children: createElement(AccessSummarySeed, { value, children: child }) }));

describe("the access counts sent with the page", () => {
  it("draws the access banners with the page when the layout sends the counts", () => {
    const html = seeded(summary({ requests: 2, reports: 1 }), createElement(AccessInbox));
    expect(html).toContain("2 people asked for access");
    expect(html).toContain("Someone reported one of your links");
    expect(html).not.toContain("Time to check who has access");
  });

  it("leaves no banner and no gap when there is nothing to say", () => {
    expect(seeded(summary(), createElement(AccessInbox))).toBe("");
    expect(seeded(null, createElement(AccessInbox))).toBe("");
  });

  it("does not play the arriving motion on a banner that was there from the start", () => {
    const html = seeded(summary({ requests: 1 }), createElement(AccessInbox));
    expect(html).toContain("1 person asked for access");
    expect(html).not.toContain("animate-rise-in");
  });

  it("writes the last review in this Drey's time zone on the server, whatever zone the server runs in", () => {
    const due = summary({ review: { everyDays: 30, doneAt: DONE, dueAt: DONE + 30 * DAY, due: true, snoozedUntil: null } });
    expect(seeded(due, createElement(AccessInbox))).toContain("Your last review was Wednesday, 4 November 2026 at 1:00 AM.");
    expect(seeded(due, createElement(AccessInbox), { timeZone: "UTC", now: NOW })).toContain("Your last review was Tuesday, 3 November 2026 at 7:30 PM.");
  });

  it("puts the counts on the Access tabs with the page", () => {
    const html = seeded(summary({ requests: 3, reports: 12 }), createElement(AccessTabs));
    expect(html).toMatch(/Requests.*>3</s);
    expect(html).toMatch(/Reports.*>12</s);
  });

  it("gives the same counts to everything else that reads them, and nothing to a guest", () => {
    const Probe = () => createElement("i", null, JSON.stringify(useAccessSummaryValue()));
    expect(seeded(summary({ requests: 4 }), createElement(Probe))).toContain("&quot;requests&quot;:4");
    expect(seeded(null, createElement(Probe))).toBe("<i>null</i>");
  });

  it("keeps the server's answer for the first draw even after the browser has newer counts", () => {
    const Probe = () => createElement("i", null, String(useAccessSummaryValue()?.requests));
    setAccessSummary(summary({ requests: 9 }));
    expect(seeded(summary({ requests: 4 }), createElement(Probe))).toBe("<i>4</i>");
  });
});

describe("the page clock", () => {
  it("hands out the server's clock until the page is live", () => {
    const Probe = () => createElement("i", null, `${usePageLive()} ${JSON.stringify(usePageClock())}`);
    expect(renderToStaticMarkup(createElement(PageClock, { value: { timeZone: "Asia/Kolkata", now: 5 }, children: createElement(Probe) }))).toBe(
      "<i>false {&quot;timeZone&quot;:&quot;Asia/Kolkata&quot;,&quot;now&quot;:5}</i>",
    );
    expect(renderToStaticMarkup(createElement(Probe))).toBe("<i>false undefined</i>");
  });
});
