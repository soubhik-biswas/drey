import { describe, expect, it } from "vitest";
import { inviteLife, inviteLinkText, inviteLinkTitle, invitePendingText } from "@/components/sharing/text";
import type { Share } from "@/components/ShareDialog";

const DAY = 86400_000;

describe("invite wording", () => {
  const now = Date.UTC(2026, 11, 14, 6, 30);
  const share = (invite: Share["invite"]): Share =>
    ({ id: 1, kind: "user", status: "pending", person: { id: null, name: null, email: "ananya@example.com" }, invite }) as Share;

  it("never talks about sending when this Drey can't email", () => {
    const text = invitePendingText(share({ endsAt: now + 7 * DAY, byEmail: false }), now);
    expect(text).toContain("copy the link and send it yourself");
    expect(text).not.toMatch(/We'll send|emails a new one|Resend/);
    expect(inviteLinkTitle({ url: "u", endsAt: now + 7 * DAY, emailed: false, replaced: false })).toBe("Invite link ready");
    expect(inviteLinkText({ url: "u", endsAt: now + 7 * DAY, emailed: false, replaced: false }, now)).toMatch(/^Copy this link and send it yourself\. Earlier links keep working\./);
  });

  it("says what Resend does when email is set up", () => {
    const text = invitePendingText(share({ endsAt: now + 7 * DAY, byEmail: true }), now);
    expect(text).toContain("Resend emails a new one to ananya@example.com, and earlier links stop working.");
    expect(inviteLinkTitle({ url: "u", endsAt: null, emailed: true, replaced: true })).toBe("Invite emailed again");
  });

  it("says when the link runs out, and when it already has", () => {
    expect(inviteLife(share({ endsAt: now + 7 * DAY, byEmail: false }), now)).toMatch(/^Invite link works until .*21 December 2026/);
    expect(inviteLife(share({ endsAt: now - 1000, byEmail: false }), now)).toBe("Invite link has run out");
    expect(inviteLife(share({ endsAt: null, byEmail: false }), now)).toBe("Invite link has run out");
  });
});
