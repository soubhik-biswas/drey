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
  ticketInfo,
  TRUST_COOKIE,
  type FirstStep,
  TRUST_DAYS,
  trustValue,
  turnOff,
  useTicket,
  verifyProof,
} from "@/lib/two-step";
import { publicUser, startSession } from "./auth";
import { mailEnabled } from "@/lib/mail";
import { listExemptions } from "@/lib/two-step-exempt";
import { remindersOn, setReminders } from "@/lib/two-step-reminders";

const meta = (ctx: Ctx) => ({ ip: ctx.ip, userAgent: ctx.req.headers.get("user-agent") ?? undefined });
const proof = (ctx: Ctx) => ({ code: ctx.body.code, recoveryCode: ctx.body.recoveryCode });

// Returns the code-step answer when this person still has to prove the second step, or null to sign straight in.
export function secondStep(ctx: Ctx, user: User, first: FirstStep = "password") {
  if (!isEnabled(user.id)) return null;
  if (isTrusted(user.id, parseCookies(ctx.req.headers.get("cookie")).get(TRUST_COOKIE))) return null;
  return { twoStep: { ticket: issueTicket(user.id, first), dreyName: dreyName() } };
}

export function policyView(owner: User) {
  return {
    ...getPolicy(),
    ownerEnabled: isEnabled(owner.id),
    people: peopleStatus(),
    remind: remindersOn(),
    mail: mailEnabled(),
    exempt: listExemptions(),
  };
}

route("POST", "/auth/two-step", (ctx) => {
  const ticket = str(ctx.body.ticket);
  const { user, first } = ticketInfo(ticket);
  const method = verifyProof(user.id, proof(ctx), meta(ctx));
  useTicket(ticket);
  startSession(ctx, user, first === "email" ? "email+code" : "password+code");
  if (ctx.body.trust === true && method === "code") {
    const value = trustValue(user.id);
    if (value) ctx.setCookie(TRUST_COOKIE, value, { maxAge: TRUST_DAYS * 86400 });
  }
  const firstLabel = first === "email" ? "email link" : "password";
  logActivity(principalForUser(user), "auth.signin", null, null, { method: method === "code" ? `${firstLabel} and code` : `${firstLabel} and recovery code` });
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

route("GET", "/settings/two-step", (ctx) => policyView(requireOwner(ctx.principal)));

route("PATCH", "/settings/two-step", (ctx) => {
  const owner = requireOwner(ctx.principal);
  const remind = ctx.body.remind;
  if (remind !== undefined && typeof remind !== "boolean") throw badRequest("Say whether to remind people by email.");
  if (remind === true && !mailEnabled()) throw badRequest("Set up email first, so Drey can send the reminders.", "mail_off");
  const policy = setPolicy(owner, { policy: ctx.body.policy, graceDays: ctx.body.graceDays });
  if (remind !== undefined) setReminders(remind);
  logActivity(ctx.principal, "settings.two-step", null, null, { policy: policy.policy, graceDays: policy.graceDays, ...(remind === undefined ? {} : { remind }) });
  return policyView(owner);
});

route("POST", "/people/:id/two-step/off", (ctx) => {
  const owner = requireOwner(ctx.principal);
  const id = Number(ctx.params.id);
  const person = Number.isInteger(id) ? getUser(id) : null;
  if (!person) throw notFound("That person isn't here any more.");
  if (person.id === owner.id) throw badRequest("Turn your own two-step sign-in off from My account.");
  removeTwoStep(person.id);
  logActivity(ctx.principal, "two-step.reset", null, null, { person: person.email });
  return policyView(owner);
});
