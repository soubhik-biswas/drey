import { route, num, str } from "../http";
import { requireOwner } from "@/lib/access";
import { getDb } from "@/lib/db";
import { badRequest } from "@/lib/errors";
import { logActivity } from "@/lib/activity";
import { getBucket } from "@/lib/buckets";
import { normalizePrefix } from "@/lib/paths";
import { getShare, publicShare } from "@/lib/shares";
import { createGroup, deleteGroup, getGroup, listGroups, shareWithGroup, updateGroup } from "@/lib/groups";
import {
  WEBHOOK_EVENTS,
  allowPrivateWebhooks,
  createWebhook,
  deleteWebhook,
  getWebhook,
  listDeliveries,
  listWebhooks,
  publicDelivery,
  publicWebhook,
  resendDelivery,
  rotateSecret,
  testWebhook,
  updateWebhook,
} from "@/lib/webhooks";
import { runStatus } from "@/lib/status";
import { aboutInfo, checkForUpdate } from "@/lib/about";
import { mailEnabled } from "@/lib/mail";

const id = (raw: string) => {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw badRequest("That id isn't valid.");
  return n;
};

route("GET", "/webhooks", (ctx) => {
  requireOwner(ctx.principal);
  return { webhooks: listWebhooks().map(publicWebhook), events: WEBHOOK_EVENTS, allowPrivate: allowPrivateWebhooks() };
});

route("POST", "/webhooks", async (ctx) => {
  requireOwner(ctx.principal);
  const { webhook, secret } = await createWebhook({ url: ctx.body.url, events: ctx.body.events });
  logActivity(ctx.principal, "webhook.create", null, null, { host: new URL(webhook.url).host, events: webhook.events.split(",") });
  return { webhook: publicWebhook(webhook), secret };
});

route("PATCH", "/webhooks/:id", async (ctx) => {
  requireOwner(ctx.principal);
  const w = await updateWebhook(id(ctx.params.id), {
    url: ctx.body.url,
    events: ctx.body.events,
    enabled: ctx.body.enabled === undefined ? undefined : ctx.body.enabled === true,
  });
  logActivity(ctx.principal, "webhook.update", null, null, { host: new URL(w.url).host, enabled: !!w.enabled });
  return { webhook: publicWebhook(w) };
});

route("DELETE", "/webhooks/:id", (ctx) => {
  requireOwner(ctx.principal);
  const w = getWebhook(id(ctx.params.id));
  deleteWebhook(w.id);
  logActivity(ctx.principal, "webhook.delete", null, null, { host: new URL(w.url).host });
  return { ok: true };
});

route("POST", "/webhooks/:id/secret", (ctx) => {
  requireOwner(ctx.principal);
  const w = getWebhook(id(ctx.params.id));
  const secret = rotateSecret(w.id);
  logActivity(ctx.principal, "webhook.secret", null, null, { host: new URL(w.url).host });
  return { secret };
});

route("POST", "/webhooks/:id/test", async (ctx) => {
  requireOwner(ctx.principal);
  const delivery = await testWebhook(id(ctx.params.id));
  return { delivery, webhook: publicWebhook(getWebhook(id(ctx.params.id))) };
});

route("GET", "/webhooks/:id/deliveries", (ctx) => {
  requireOwner(ctx.principal);
  const w = getWebhook(id(ctx.params.id));
  return { deliveries: listDeliveries(w.id).map(publicDelivery) };
});

route("POST", "/webhooks/:id/deliveries/:delivery/resend", async (ctx) => {
  requireOwner(ctx.principal);
  const delivery = await resendDelivery(id(ctx.params.id), id(ctx.params.delivery));
  return { delivery, webhook: publicWebhook(getWebhook(id(ctx.params.id))) };
});

route("GET", "/groups", (ctx) => {
  requireOwner(ctx.principal);
  const guests = getDb().prepare("select id, name, email from users where role = 'guest' order by name collate nocase").all();
  return { groups: listGroups(ctx.origin), guests, mail: mailEnabled() };
});

route("POST", "/groups", (ctx) => {
  requireOwner(ctx.principal);
  const g = createGroup({ name: ctx.body.name, members: ctx.body.members });
  logActivity(ctx.principal, "group.create", null, null, { name: g.name });
  return { group: listGroups(ctx.origin).find((x) => x.id === g.id) };
});

route("PATCH", "/groups/:id", (ctx) => {
  requireOwner(ctx.principal);
  const g = updateGroup(id(ctx.params.id), { name: ctx.body.name, members: ctx.body.members });
  logActivity(ctx.principal, "group.update", null, null, { name: g.name });
  return { group: listGroups(ctx.origin).find((x) => x.id === g.id) };
});

route("DELETE", "/groups/:id", (ctx) => {
  requireOwner(ctx.principal);
  const g = deleteGroup(id(ctx.params.id));
  logActivity(ctx.principal, "group.delete", null, null, { name: g.name });
  return { ok: true };
});

route("POST", "/groups/:id/shares", async (ctx) => {
  const owner = requireOwner(ctx.principal);
  const groupId = id(ctx.params.id);
  getGroup(groupId);
  const bucketId = num(ctx.body.bucket);
  const rawTarget = str(ctx.body.target).trim().replace(/^\/+/, "");
  const target = rawTarget === "" || rawTarget.endsWith("/") ? normalizePrefix(rawTarget) : rawTarget;
  const r = await shareWithGroup(owner, groupId, { bucketId, target, role: str(ctx.body.role), endsAt: num(ctx.body.endsAt), message: str(ctx.body.message) });
  logActivity(ctx.principal, "share.group", bucketId, target, { group: r.group.name, role: r.share.role, endsAt: r.share.ends_at });
  const share = getShare(r.share.id);
  return { share: publicShare({ ...share, bucket_name: getBucket(bucketId).name, group_name: r.group.name }, ctx.origin), emailed: r.emailed };
});

route("GET", "/status", async (ctx) => {
  requireOwner(ctx.principal);
  return runStatus();
});

route("GET", "/about", (ctx) => {
  requireOwner(ctx.principal);
  return aboutInfo(ctx.origin);
});

route("POST", "/about/check", async (ctx) => {
  requireOwner(ctx.principal);
  return { update: await checkForUpdate({ force: ctx.body.force === true }) };
});
