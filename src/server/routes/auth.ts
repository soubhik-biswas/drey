import { parseCookies, route, str, type Ctx } from "../http";
import { adoptTimeZone } from "@/lib/settings";
import {
  checkPassword,
  createOwner,
  createSession,
  destroySession,
  destroyUserSessions,
  dreyName,
  getOwner,
  resetInfo,
  SESSION_COOKIE,
  sessionDays,
  setPassword,
  signInWithPassword,
  useResetLink,
  validateEmail,
  type SignInMethod,
  type User,
} from "@/lib/auth";
import { principalForUser, principalUser, requireOwner, requireUser } from "@/lib/access";
import { getDb, getMeta, setMeta } from "@/lib/db";
import { badRequest, unauthorized } from "@/lib/errors";
import { listBuckets } from "@/lib/buckets";
import { endingSoonCount } from "@/lib/shares";
import { logActivity } from "@/lib/activity";
import { listDevices, revokeDevice, revokeOtherDevices } from "@/lib/devices";
import { authenticationOptions, deletePasskey, listPasskeys, registrationOptions, verifyAuthentication, verifyRegistration } from "@/lib/passkeys";
import { secondStep } from "./two-step";

export function startSession(ctx: Ctx, user: User, method: SignInMethod | null = null) {
  const token = createSession(user.id, ctx.ip, ctx.req.headers.get("user-agent") ?? undefined, method);
  ctx.setCookie(SESSION_COOKIE, token, { maxAge: sessionDays() * 86400 });
}

export const publicUser = (u: User) => ({ id: u.id, name: u.name, email: u.email, role: u.role });

route("GET", "/state", (ctx) => {
  const owner = getOwner();
  const buckets = listBuckets();
  const me = principalUser(ctx.principal);
  const isOwner = ctx.principal.type === "owner";
  return {
    dreyName: dreyName(),
    origin: ctx.origin,
    setup: { owner: !!owner, bucket: buckets.length > 0, done: getMeta("setup_done") === "1" },
    me: me ? publicUser(me) : null,
    nav: me
      ? {
          buckets: isOwner
            ? buckets.map((b) => ({ id: b.id, name: b.name, reachable: !!b.reachable, scanning: b.scan_state === "running" }))
            : [],
          endingSoon: isOwner ? endingSoonCount() : 0,
        }
      : null,
  };
});

route("POST", "/setup/owner", (ctx) => {
  const user = createOwner({
    name: str(ctx.body.name),
    email: str(ctx.body.email),
    password: str(ctx.body.password),
    dreyName: str(ctx.body.dreyName),
  });
  adoptTimeZone(str(ctx.body.timeZone));
  startSession(ctx, user, "password");
  logActivity({ type: "owner", user }, "setup.owner");
  return { user: publicUser(user) };
});

route("POST", "/setup/done", (ctx) => {
  requireOwner(ctx.principal);
  setMeta("setup_done", "1");
  return { ok: true };
});

route("POST", "/auth/signin", (ctx) => {
  const user = signInWithPassword(str(ctx.body.email), str(ctx.body.password), ctx.ip);
  const pending = secondStep(ctx, user, "password");
  if (pending) return pending;
  startSession(ctx, user, "password");
  logActivity(principalForUser(user), "auth.signin", null, null, { method: "password" });
  return { user: publicUser(user) };
});

route("POST", "/auth/signout", (ctx) => {
  const cookie = ctx.req.headers.get("cookie") ?? "";
  const token = /(?:^|;\s*)drey_session=([^;]+)/.exec(cookie)?.[1];
  destroySession(token ? decodeURIComponent(token) : undefined);
  ctx.clearCookie(SESSION_COOKIE);
  return { ok: true };
});

route("POST", "/auth/passkey/login-options", (ctx) => authenticationOptions(ctx.origin));

route("POST", "/auth/passkey/login", async (ctx) => {
  const user = await verifyAuthentication(ctx.origin, str(ctx.body.challengeId), ctx.body.response as never);
  startSession(ctx, user, "passkey");
  logActivity(principalForUser(user), "auth.signin", null, null, { method: "passkey" });
  return { user: publicUser(user) };
});

route("POST", "/auth/passkey/register-options", (ctx) => registrationOptions(requireUser(ctx.principal), ctx.origin));

route("POST", "/auth/passkey/register", async (ctx) => {
  const user = requireUser(ctx.principal);
  await verifyRegistration(user, ctx.origin, str(ctx.body.challengeId), ctx.body.response as never, str(ctx.body.name));
  logActivity(ctx.principal, "passkey.add");
  return { passkeys: listPasskeys(user.id) };
});

route("GET", "/me/passkeys", (ctx) => ({ passkeys: listPasskeys(requireUser(ctx.principal).id) }));

route("DELETE", "/me/passkeys/:id", (ctx) => {
  const user = requireUser(ctx.principal);
  deletePasskey(user.id, ctx.params.id);
  return { passkeys: listPasskeys(user.id) };
});

const sessionToken = (ctx: Ctx) => parseCookies(ctx.req.headers.get("cookie")).get(SESSION_COOKIE);

route("GET", "/me/sessions", (ctx) => ({ sessions: listDevices(requireUser(ctx.principal).id, sessionToken(ctx)) }));

route("DELETE", "/me/sessions/:id", (ctx) => {
  const user = requireUser(ctx.principal);
  const token = sessionToken(ctx);
  const { current, device } = revokeDevice(user.id, ctx.params.id, token);
  logActivity(ctx.principal, "auth.signout-device", null, null, { device });
  if (current) {
    ctx.clearCookie(SESSION_COOKIE);
    return { sessions: [], signedOut: true };
  }
  return { sessions: listDevices(user.id, token), signedOut: false };
});

route("POST", "/me/sessions/signout-others", (ctx) => {
  const user = requireUser(ctx.principal);
  const token = sessionToken(ctx);
  const count = revokeOtherDevices(user.id, token);
  if (count > 0) logActivity(ctx.principal, "auth.signout-others", null, null, { devices: count });
  return { count, sessions: listDevices(user.id, token) };
});

route("PATCH", "/me", (ctx) => {
  const user = requireUser(ctx.principal);
  const d = getDb();
  if (ctx.body.name !== undefined) {
    const name = str(ctx.body.name).trim();
    if (!name) throw badRequest("Enter your name.");
    d.prepare("update users set name = ? where id = ?").run(name.slice(0, 120), user.id);
  }
  if (ctx.body.email !== undefined && user.role === "owner") {
    d.prepare("update users set email = ? where id = ?").run(validateEmail(ctx.body.email), user.id);
  }
  if (ctx.body.newPassword !== undefined) {
    if (!checkPassword(user.id, str(ctx.body.currentPassword))) throw unauthorized("Your current password isn't right.");
    setPassword(user.id, str(ctx.body.newPassword));
    destroyUserSessions(user.id);
    const fresh = d.prepare("select id, email, name, role, created_at, last_seen_at from users where id = ?").get(user.id) as User;
    startSession(ctx, fresh, user.session_method ?? "password");
    logActivity(ctx.principal, "auth.password");
  }
  const fresh = d.prepare("select id, email, name, role, created_at, last_seen_at from users where id = ?").get(user.id) as User;
  return { user: publicUser(fresh) };
});

route("GET", "/reset/:token", (ctx) => {
  const user = resetInfo(ctx.params.token);
  return user ? { ok: true, name: user.name, email: user.email, dreyName: dreyName() } : { ok: false, dreyName: dreyName() };
});

route("POST", "/reset/:token", (ctx) => {
  const user = useResetLink(ctx.params.token, str(ctx.body.password));
  const pending = secondStep(ctx, user, "password");
  if (pending) return pending;
  startSession(ctx, user, "password");
  return { user: publicUser(user) };
});
