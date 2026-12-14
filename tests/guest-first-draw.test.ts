import fs from "node:fs";
import path from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { unseenAnswers as answersFor } from "@/lib/access-review";
import { PageClock } from "@/client/page-clock";
import { RequestUpdates, RequestUpdatesSeed } from "@/components/access/AccessInbox";
import { putAway, stillShown, unseenAnswers, type Answer, type RequestUpdates as Sent } from "@/components/access/request-updates";

vi.mock("next/navigation", () => ({ usePathname: () => "/shared", useRouter: () => ({}), useSearchParams: () => new URLSearchParams() }));

const root = path.join(__dirname, "..", "src");
const DAY = 86400_000;
const NOW = Date.UTC(2026, 11, 14, 4, 0);
const ANSWERED = Date.UTC(2026, 11, 13, 19, 30);

const yes: Answer = { id: 7, status: "approved", targetName: "Site photos", decidedAt: ANSWERED };
const no: Answer = { id: 8, status: "declined", targetName: "Wedding 2026", decidedAt: null };

const drawn = (value: Sent | null, child: ReactNode = createElement(RequestUpdates)) =>
  renderToStaticMarkup(createElement(PageClock, { value: { timeZone: "Asia/Kolkata", now: NOW }, children: createElement(RequestUpdatesSeed, { value, children: child }) }));

describe("the owner's answers on Shared with you", () => {
  it("are drawn with the page when the layout sends them", () => {
    const html = drawn({ ownerName: "Ritika Sen", requests: [yes, no] });
    expect(html).toContain("Ritika Sen said yes to Site photos");
    expect(html).toContain("Ritika Sen said no to Wedding 2026");
    expect(html).toContain("Got it");
  });

  it("leave no banner and no gap when there is nothing to tell", () => {
    expect(drawn({ ownerName: "Ritika Sen", requests: [] })).toBe("");
    expect(drawn(null)).toBe("");
  });

  it("do not play the arriving motion when they were there from the start", () => {
    expect(drawn({ ownerName: null, requests: [yes] })).not.toContain("animate-rise-in");
  });

  it("write the time in this Drey's zone while the server draws them", () => {
    expect(drawn({ ownerName: null, requests: [yes] })).toContain("The owner said yes to Site photos");
    expect(drawn({ ownerName: null, requests: [yes] })).toContain("Answered today at 1:00\u00a0AM.");
  });

  it("keep only answers that are decided and not yet seen", () => {
    const asked = [
      { ...yes, seen: false },
      { ...no, seen: true },
      { id: 9, status: "open" as const, targetName: "Bills", decidedAt: null, seen: false },
    ];
    expect(unseenAnswers(asked)).toEqual([yes]);
  });

  it("stay put away after Got it, even on a page restored by Back", () => {
    expect(stillShown([yes, no])).toEqual([yes, no]);
    putAway([7]);
    expect(stillShown([yes, no])).toEqual([no]);
  });

  it("come from the layout, which reads them for whoever is signed in", () => {
    const layout = fs.readFileSync(path.join(root, "app", "(app)", "shared", "layout.tsx"), "utf8");
    expect(layout).toContain("unseenAnswers(me.id)");
    expect(layout).toContain("<RequestUpdatesSeed value={updates}>{children}</RequestUpdatesSeed>");
  });
});

describe("reading the owner's answers for a page", () => {
  let fake: FakeS3;
  beforeEach(() => {
    ({ fake } = freshEnv());
  });

  it("gives a guest the answers they have not seen, and nothing once they are seen", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    fake.put("family-drive", "Site photos/kitchen.jpg", "a");
    fake.put("family-drive", "Wedding 2026/haldi.jpg", "b");
    await scan(owner, bucketId);
    const s = await owner.post("/shares", { bucket: bucketId, target: "Wedding 2026/", kind: "user", email: "arnab@example.com", role: "viewer", endsAt: Date.now() + 10 * DAY });
    const guest = new Client();
    await guest.post(`/invites/${s.data.url.split("/invite/")[1]}/accept`, { name: "Arnab Banerjee", password: "long-enough-pass" });
    const guestId = (getDb().prepare("select id from users where email = ?").get("arnab@example.com") as { id: number }).id;

    await guest.post("/access/requests", { bucket: bucketId, target: "Site photos/" });
    expect(answersFor(guestId)).toEqual([]);

    const id = (await owner.get("/access/requests")).data.requests[0].id as number;
    await owner.post(`/access/requests/${id}/decline`);
    const answers = answersFor(guestId);
    expect(answers).toHaveLength(1);
    expect(answers[0]).toMatchObject({ id, status: "declined", targetName: "Site photos" });
    expect(typeof answers[0].decidedAt).toBe("number");

    await guest.post("/access/requests/seen", { ids: [id] });
    expect(answersFor(guestId)).toEqual([]);
  });
});
