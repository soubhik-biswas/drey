import { route, str } from "../http";
import { principalUser, requireRole, requireUser } from "@/lib/access";
import { getBucket } from "@/lib/buckets";
import { badRequest } from "@/lib/errors";
import { isFolderKey } from "@/lib/paths";
import {
  listNotifications,
  markAllRead,
  markRead,
  notificationPrefs,
  recentOpens,
  recordOpen,
  setNotificationPref,
  unreadCount,
} from "@/lib/notifications";

const positiveInt = (v: unknown, what: string): number => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw badRequest(`Missing ${what}.`);
  return n;
};

route("GET", "/notifications", (ctx) => {
  const user = requireUser(ctx.principal);
  const before = ctx.query.get("before");
  const limit = ctx.query.get("limit");
  return {
    notifications: listNotifications(user.id, {
      before: before ? positiveInt(before, "position") : undefined,
      limit: limit ? positiveInt(limit, "limit") : undefined,
    }),
    unread: unreadCount(user.id),
  };
});

route("GET", "/notifications/unread", (ctx) => ({ unread: unreadCount(requireUser(ctx.principal).id) }));

route("POST", "/notifications/read-all", (ctx) => {
  const user = requireUser(ctx.principal);
  return { marked: markAllRead(user.id), unread: 0 };
});

route("POST", "/notifications/:id/read", (ctx) => {
  const user = requireUser(ctx.principal);
  markRead(user.id, positiveInt(ctx.params.id, "notification"));
  return { unread: unreadCount(user.id) };
});

route("GET", "/notifications/preferences", (ctx) => ({ preferences: notificationPrefs(requireUser(ctx.principal)) }));

route("PATCH", "/notifications/preferences", (ctx) => {
  const user = requireUser(ctx.principal);
  setNotificationPref(user, ctx.body.type, ctx.body.inApp);
  return { preferences: notificationPrefs(user) };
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
