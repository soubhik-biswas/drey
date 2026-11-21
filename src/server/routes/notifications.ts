import { route, str } from "../http";
import { principalUser, requireRole, requireUser } from "@/lib/access";
import { getBucket } from "@/lib/buckets";
import { badRequest } from "@/lib/errors";
import { isFolderKey } from "@/lib/paths";
import {
  emailSettings,
  listNotifications,
  openRequestCount,
  markAllRead,
  markRead,
  notificationPrefs,
  recentOpens,
  recordOpen,
  setNotificationPref,
  setQuiet,
  unreadCount,
} from "@/lib/notifications";
import { folderRuleCount } from "@/lib/notification-folders";

const positiveInt = (v: unknown, what: string): number => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw badRequest(`Missing ${what}.`);
  return n;
};

route("GET", "/notifications", (ctx) => {
  const user = requireUser(ctx.principal);
  const before = ctx.query.get("before");
  const after = ctx.query.get("after");
  const limit = ctx.query.get("limit");
  if (before && after) throw badRequest("Ask for older or newer notifications, not both.");
  return {
    notifications: listNotifications(user.id, {
      before: before ? positiveInt(before, "position") : undefined,
      after: after ? positiveInt(after, "position") : undefined,
      limit: limit ? positiveInt(limit, "limit") : undefined,
    }),
    unread: unreadCount(user.id),
    requests: openRequestCount(user),
  };
});

route("GET", "/notifications/unread", (ctx) => {
  const user = requireUser(ctx.principal);
  return { unread: unreadCount(user.id), requests: openRequestCount(user) };
});

route("POST", "/notifications/read-all", (ctx) => {
  const user = requireUser(ctx.principal);
  return { marked: markAllRead(user.id), unread: 0 };
});

route("POST", "/notifications/:id/read", (ctx) => {
  const user = requireUser(ctx.principal);
  markRead(user.id, positiveInt(ctx.params.id, "notification"));
  return { unread: unreadCount(user.id) };
});

function prefsJson(user: ReturnType<typeof requireUser>) {
  return { preferences: notificationPrefs(user), email: emailSettings(user), folders: user.role === "owner" ? folderRuleCount(user.id) : null };
}

route("GET", "/notifications/preferences", (ctx) => prefsJson(requireUser(ctx.principal)));

route("PATCH", "/notifications/preferences", (ctx) => {
  const user = requireUser(ctx.principal);
  if (ctx.body.quiet !== undefined) {
    setQuiet(user, ctx.body.quiet);
    if (ctx.body.type === undefined) return prefsJson(user);
  }
  setNotificationPref(user, ctx.body.type, { inApp: ctx.body.inApp, email: ctx.body.email });
  return prefsJson(user);
});

route("GET", "/opens", (ctx) => {
  requireUser(ctx.principal);
  const limit = ctx.query.get("limit");
  return { files: recentOpens(ctx.principal, limit ? positiveInt(limit, "limit") : undefined) };
});

route("POST", "/opens", (ctx) => {
  const bucket = getBucket(positiveInt(ctx.body.bucket, "storage"));
  const key = str(ctx.body.key);
  if (!key || isFolderKey(key)) throw badRequest("Pick a file to open.");
  requireRole(ctx.principal, bucket.id, key, "read");
  const user = principalUser(ctx.principal);
  if (!user) return { recorded: false };
  recordOpen(user, bucket.id, key);
  return { recorded: true };
});
