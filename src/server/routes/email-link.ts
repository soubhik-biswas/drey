import { route, str } from "../http";
import { startSession, publicUser } from "./auth";
import { secondStep } from "./two-step";
import { principalForUser, requireOwner } from "@/lib/access";
import { logActivity } from "@/lib/activity";
import { mailEnabled } from "@/lib/mail";
import { badRequest } from "@/lib/errors";
import { EMAIL_LINK_MINUTES, emailLinksAllowed, emailLinksAvailable, redeemEmailLink, requestEmailLink, setEmailLinksAllowed } from "@/lib/email-link";

route("GET", "/auth/email-link", () => ({ available: emailLinksAvailable(), minutes: EMAIL_LINK_MINUTES }));

route("POST", "/auth/email-link", (ctx) => {
  const { expiresAt } = requestEmailLink({ email: ctx.body.email, ip: ctx.ip, next: ctx.body.next });
  return { ok: true, expiresAt };
});

route("POST", "/auth/email-link/redeem", (ctx) => {
  const { user, next } = redeemEmailLink(str(ctx.body.token));
  const pending = secondStep(ctx, user, "email");
  if (pending) return { ...pending, next };
  startSession(ctx, user, "email");
  logActivity(principalForUser(user), "auth.signin", null, null, { method: "email" });
  return { user: publicUser(user), next };
});

const linkSettings = () => ({ on: emailLinksAllowed(), mail: mailEnabled(), address: !!process.env.DREY_PUBLIC_URL, minutes: EMAIL_LINK_MINUTES });

route("GET", "/settings/email-links", (ctx) => {
  requireOwner(ctx.principal);
  return linkSettings();
});

route("PATCH", "/settings/email-links", (ctx) => {
  requireOwner(ctx.principal);
  if (typeof ctx.body.on !== "boolean") throw badRequest("Say whether email sign-in links are on or off.");
  setEmailLinksAllowed(ctx.body.on);
  logActivity(ctx.principal, "settings.update", null, null, { emailLinks: ctx.body.on });
  return linkSettings();
});
