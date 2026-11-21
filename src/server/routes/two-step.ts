import { parseCookies, route, str, type Ctx } from "../http";
import { dreyName, getUser, type User } from "@/lib/auth";
import { principalForUser, requireOwner, requireUser } from "@/lib/access";
import { badRequest, notFound } from "@/lib/errors";
import { logActivity } from "@/lib/activity";
import {
  cancelEnrolment,
  confirmEnrolment,
  getPolicy,
  isEnabled,
  isTrusted,
  issueTicket,
  peopleStatus,
  regenerateCodes,
  removeTwoStep,
  setPolicy,
  startEnrolment,
  statusFor,
  ticketUser,
  TRUST_COOKIE,
  TRUST_DAYS,
  trustValue,
  turnOff,
  useTicket,
  verifyProof,
} from "@/lib/two-step";
import { publicUser, startSession } from "./auth";

const meta = (ctx: Ctx) => ({ ip: ctx.ip, userAgent: ctx.req.headers.get("user-agent") ?? undefined });
const proof = (ctx: Ctx) => ({ code: ctx.body.code, recoveryCode: ctx.body.recoveryCode });

// Returns the code-step answer when this person still has to prove the second step, or null to sign straight in.
export function secondStep(ctx: Ctx, user: User) {
  if (!isEnabled(user.id)) return null;
  if (isTrusted(user.id, parseCookies(ctx.req.headers.get("cookie")).get(TRUST_COOKIE))) return null;
  return { twoStep: { ticket: issueTicket(user.id), dreyName: dreyName() } };
}

route("POST", "/auth/two-step", (ctx) => {
  const ticket = str(ctx.body.ticket);
  const user = ticketUser(ticket);
  const method = verifyProof(user.id, proof(ctx), meta(ctx));
  useTicket(ticket);
  startSession(ctx, user);
  if (ctx.body.trust === true && method === "code") {
    const value = trustValue(user.id);
    if (value) ctx.setCookie(TRUST_COOKIE, value, { maxAge: TRUST_DAYS * 86400 });
  }
  logActivity(principalForUser(user), "auth.signin", null, null, { method: method === "code" ? "password and code" : "password and recovery code" });
  const s = statusFor(user);
  return { user: publicUser(user), recoveryLeft: method === "recovery code" ? s.recovery.left : undefined };
});

route("GET", "/me/two-step", (ctx) => statusFor(requireUser(ctx.principal)));

route("POST", "/me/two-step/setup", (ctx) => startEnrolment(requireUser(ctx.principal)));

route("DELETE", "/me/two-step/setup", (ctx) => {
  const user = requireUser(ctx.principal);
  cancelEnrolment(user.id);
  return statusFor(user);
});

route("POST", "/me/two-step/confirm", (ctx) => {
  const user = requireUser(ctx.principal);
  const codes = confirmEnrolment(user, ctx.body.code);
  logActivity(ctx.principal, "two-step.on");
  return { codes, status: statusFor(user) };
});

route("POST", "/me/two-step/off", (ctx) => {
  const user = requireUser(ctx.principal);
  turnOff(user, proof(ctx), meta(ctx));
  ctx.clearCookie(TRUST_COOKIE);
  logActivity(ctx.principal, "two-step.off");
  return statusFor(user);
});

route("POST", "/me/two-step/recovery-codes", (ctx) => {
  const user = requireUser(ctx.principal);
  const codes = regenerateCodes(user, proof(ctx), meta(ctx));
  logActivity(ctx.principal, "two-step.codes");
  return { codes, status: statusFor(user) };
});

route("GET", "/settings/two-step", (ctx) => {
  const owner = requireOwner(ctx.principal);
  return { ...getPolicy(), ownerEnabled: isEnabled(owner.id), people: peopleStatus() };
});

route("PATCH", "/settings/two-step", (ctx) => {
  const owner = requireOwner(ctx.principal);
  const policy = setPolicy(owner, { policy: ctx.body.policy, graceDays: ctx.body.graceDays });
  logActivity(ctx.principal, "settings.two-step", null, null, { policy: policy.policy, graceDays: policy.graceDays });
  return { ...policy, ownerEnabled: isEnabled(owner.id), people: peopleStatus() };
});

route("POST", "/people/:id/two-step/off", (ctx) => {
  const owner = requireOwner(ctx.principal);
  const id = Number(ctx.params.id);
  const person = Number.isInteger(id) ? getUser(id) : null;
  if (!person) throw notFound("That person isn't here any more.");
  if (person.id === owner.id) throw badRequest("Turn your own two-step sign-in off from My account.");
  removeTwoStep(person.id);
  logActivity(ctx.principal, "two-step.reset", null, null, { person: person.email });
  return { ...getPolicy(), ownerEnabled: isEnabled(owner.id), people: peopleStatus() };
});
