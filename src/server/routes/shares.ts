import { hosting } from "@/lib/hosting";
import { parseCookies, route, str, num, type Ctx } from "../http";
import { principalForUser, requireOwner, requireUser, type ShareRow } from "@/lib/access";
import { getDb, now, tx } from "@/lib/db";
import { badRequest, notFound } from "@/lib/errors";
import {
  acceptInvite,
  ancestorShares,
  copyInviteLink,
  countLinkView,
  createShare,
  LINK_VISIT_SECONDS,
  linkVisitCookieName,
  getShare,
  invitePublicInfo,
  linkPublicInfo,
  listShares,
  publicShare,
  recentPeopleShares,
  sharedWith,
  stopShare,
  unlockLink,
  updateShare,
  resendInvite,
} from "@/lib/shares";
import { encrypt, randomToken, sha256 } from "@/lib/crypto";
import { passkeyCount } from "@/lib/auth";
import { testMail } from "@/lib/mail";
import { reconsiderSkipped } from "@/lib/content";
import { clearThumbnails, thumbnailDiskUse } from "@/lib/thumbs";
import { formatInZone } from "@/lib/settings";
import { logActivity } from "@/lib/activity";
import { startSession, publicUser } from "./auth";
import { createResetLink, destroyUserSessions, getUser } from "@/lib/auth";
import { sendMail, mailEnabled } from "@/lib/mail";
import { adoptTimeZone, getSettings, updateSettings } from "@/lib/settings";
import { listActivity } from "@/lib/activity";
import { hasTool } from "@/lib/tools";
import { clearContentIndex, contentStats } from "@/lib/content";
import { publicUrl, thumbnailsEnabled } from "@/lib/config";
import { getMeta } from "@/lib/db";
import { getBucket } from "@/lib/buckets";
import { normalizePrefix } from "@/lib/paths";
import { findTarget } from "@/lib/share-target";

route("GET", "/shares", (ctx) => {
  const owner = requireOwner(ctx.principal);
  const bucketId = Number(ctx.query.get("bucket")) || undefined;
  const meta = { owner: { name: owner.name, email: owner.email }, mail: mailEnabled() };
  if (ctx.query.has("ancestorsOf")) {
    if (!bucketId) throw badRequest("Pick the storage first.");
    getBucket(bucketId);
    return { shares: ancestorShares(bucketId, str(ctx.query.get("ancestorsOf"))).map((s) => publicShare(s, ctx.origin)), ...meta };
  }
  const target = ctx.query.has("target") ? str(ctx.query.get("target")) : undefined;
  const includeEnded = ctx.query.get("all") === "1";
  return { shares: listShares({ bucketId, target, includeEnded }).map((s) => publicShare(s, ctx.origin)), ...meta };
});

// Who a share is for, so Activity reads as a history per person or group.
function whoOf(s: ShareRow): { email?: string; group?: string } | undefined {
  if (s.group_id) return { group: (getDb().prepare("select name from people_groups where id = ?").get(s.group_id) as { name: string } | undefined)?.name ?? "Group" };
  if (s.kind !== "user") return undefined;
  const email = (s.user_id ? getUser(s.user_id)?.email : null) ?? s.invite_email;
  return email ? { email } : undefined;
}

route("POST", "/shares", async (ctx) => {
  const owner = requireOwner(ctx.principal);
  const kind = ctx.body.kind === "link" ? "link" : "user";
  const bucketId = num(ctx.body.bucket);
  const target = await findTarget(bucketId, str(ctx.body.target));
  const r = await createShare(
    owner,
    {
      bucketId,
      target,
      kind,
      email: str(ctx.body.email),
      role: str(ctx.body.role),
      endsAt: num(ctx.body.endsAt),
      password: str(ctx.body.password),
      message: str(ctx.body.message),
      allowDownload: ctx.body.allowDownload !== false,
    },
    ctx.origin,
  );
  logActivity(ctx.principal, kind === "link" ? "share.link" : "share.invite", bucketId, target, {
    role: r.share.role,
    email: kind === "user" ? str(ctx.body.email) : undefined,
    endsAt: r.share.ends_at,
  });
  return { share: publicShare({ ...r.share, bucket_name: getBucket(bucketId).name }, ctx.origin), url: r.url, emailed: r.emailed, mail: mailEnabled() };
});

route("PATCH", "/shares/:id", (ctx) => {
  requireOwner(ctx.principal);
  const id = Number(ctx.params.id);
  const paused = ctx.body.paused;
  if (paused !== undefined && typeof paused !== "boolean") throw badRequest("Send paused as true or false.");
  const wasPaused = !!getShare(id).paused_at;
  const s = updateShare(id, {
    paused,
    endsAt: ctx.body.endsAt === undefined ? undefined : num(ctx.body.endsAt),
    role: ctx.body.role === undefined ? undefined : str(ctx.body.role),
    password: ctx.body.password === undefined ? undefined : ctx.body.password === null ? null : str(ctx.body.password),
    allowDownload: ctx.body.allowDownload === undefined ? undefined : ctx.body.allowDownload === true,
  });
  if (paused !== undefined && paused !== wasPaused) logActivity(ctx.principal, paused ? "share.pause" : "share.resume", s.bucket_id, s.target);
  if (paused === undefined || Object.keys(ctx.body).some((k) => k !== "paused")) logActivity(ctx.principal, "share.update", s.bucket_id, s.target, { endsAt: s.ends_at, role: s.role, ...whoOf(s) });
  return { share: publicShare({ ...s, bucket_name: getBucket(s.bucket_id).name }, ctx.origin) };
});

route("DELETE", "/shares/:id", (ctx) => {
  requireOwner(ctx.principal);
  const s = getShare(Number(ctx.params.id));
  stopShare(s.id);
  logActivity(ctx.principal, "share.stop", s.bucket_id, s.target, whoOf(s));
  return { ok: true };
});

route("POST", "/shares/:id/resend", async (ctx) => {
  const owner = requireOwner(ctx.principal);
  const r = await resendInvite(Number(ctx.params.id), owner, ctx.origin);
  const s = getShare(Number(ctx.params.id));
  logActivity(ctx.principal, "share.resend", s.bucket_id, s.target, { email: s.invite_email });
  return r;
});

route("POST", "/shares/:id/invite-link", (ctx) => {
  requireOwner(ctx.principal);
  const r = copyInviteLink(Number(ctx.params.id), ctx.origin);
  const s = getShare(Number(ctx.params.id));
  logActivity(ctx.principal, "share.invite-link", s.bucket_id, s.target, { email: s.invite_email });
  return r;
});

route("GET", "/shared-with-me", (ctx) => {
  const user = requireUser(ctx.principal);
  return { shares: sharedWith(user.id).map((s) => publicShare(s, ctx.origin)) };
});

route("GET", "/invites/:token", (ctx) => invitePublicInfo(ctx.params.token));

route("POST", "/invites/:token/accept", (ctx) => {
  const { user, share } = acceptInvite(ctx.params.token, { name: str(ctx.body.name), password: str(ctx.body.password) });
  startSession(ctx, user, "password");
  logActivity(principalForUser(user), "invite.accept", share.bucket_id, share.target);
  return { user: publicUser(user), share: publicShare({ ...share, bucket_name: getBucket(share.bucket_id).name }, ctx.origin) };
});

route("GET", "/links/:token", (ctx) => {
  const info = linkPublicInfo(ctx.params.token);
  if (info.state !== "ok") return info;
  const unlocked = ctx.principal.type === "link" && ctx.principal.share.id === info.shareId && ctx.principal.unlocked;
  const share = getShare(info.shareId!);
  if (!byOwnerOf(ctx) && (!share.last_used_at || Date.now() - share.last_used_at > 3600_000)) {
    getDb().prepare("update shares set last_used_at = ? where id = ?").run(Date.now(), share.id);
    logActivity({ type: "link", share, unlocked: true }, "link.open", share.bucket_id, share.target);
  }
  const open = unlocked || !info.needsPassword;
  if (open) noteLinkVisit(ctx, share);
  return { ...info, unlocked: open, allowDownload: share.allow_download !== 0 };
});

const byOwnerOf = (ctx: Ctx) => ctx.principal.type === "owner" || (ctx.principal.type === "link" && !!ctx.principal.byOwner);

function noteLinkVisit(ctx: Ctx, share: ShareRow) {
  const name = linkVisitCookieName(share.id);
  const returning = parseCookies(ctx.req.headers.get("cookie")).has(name);
  ctx.setCookie(name, "1", { maxAge: LINK_VISIT_SECONDS });
  if (!returning && !byOwnerOf(ctx)) countLinkView(share.id);
}

route("POST", "/links/:token/unlock", (ctx) => {
  const { cookieName, value, share } = unlockLink(ctx.params.token, str(ctx.body.password));
  ctx.setCookie(cookieName, value, { maxAge: Math.max(60, Math.floor((share.ends_at - now()) / 1000)) });
  noteLinkVisit(ctx, share);
  logActivity({ type: "link", share, unlocked: true }, "link.unlock", share.bucket_id, share.target);
  return { ok: true };
});

route("GET", "/people", (ctx) => {
  const owner = requireOwner(ctx.principal);
  const d = getDb();
  const users = d.prepare("select id, email, name, role, created_at, last_seen_at from users where role = 'guest' order by name collate nocase").all() as {
    id: number;
    email: string;
    name: string;
    created_at: number;
    last_seen_at: number | null;
  }[];
  const passkeys = new Map((d.prepare("select user_id, count(*) as n from passkeys group by user_id").all() as { user_id: number; n: number }[]).map((r) => [r.user_id, r.n]));
  const signIn = (id: number) => (passkeys.get(id) ? "Passkey + password" : "Password");
  const memberships = d
    .prepare("select m.user_id, g.id, g.name from people_group_members m join people_groups g on g.id = m.group_id order by g.name collate nocase")
    .all() as { user_id: number; id: number; name: string }[];
  const rows = recentPeopleShares();
  const item = (s: (typeof rows)[number], via: { group: { id: number; name: string } } | null) => ({ ...publicShare(s, ctx.origin), via });
  const live = (a: { status: string }) => a.status !== "ended" && a.status !== "stopped";

  const invites = new Map<string, typeof rows>();
  for (const s of rows) {
    if (s.user_id || s.group_id || !s.invite_email) continue;
    const key = s.invite_email.toLowerCase();
    invites.set(key, [...(invites.get(key) ?? []), s]);
  }

  return {
    owner: { ...publicUser(owner), lastSeenAt: owner.last_seen_at, signIn: signIn(owner.id) },
    people: users.map((u) => {
      const groups = memberships.filter((m) => m.user_id === u.id).map((m) => ({ id: m.id, name: m.name }));
      const access = [
        ...rows.filter((s) => s.user_id === u.id).map((s) => item(s, null)),
        ...rows.flatMap((s) => {
          const g = s.group_id ? groups.find((x) => x.id === s.group_id) : undefined;
          return g ? [item(s, { group: g })] : [];
        }),
      ];
      return {
        id: u.id,
        email: u.email,
        name: u.name,
        createdAt: u.created_at,
        lastSeenAt: u.last_seen_at,
        signIn: signIn(u.id),
        status: access.some(live) ? "active" : "no-shares",
        groups,
        access,
      };
    }),
    invites: [...invites]
      .map(([email, list]) => {
        const ends = list.filter((s) => s.ends_at > now() && s.invite_link_ends !== null).map((s) => s.invite_link_ends!);
        return {
          email,
          createdAt: Math.min(...list.map((s) => s.created_at)),
          linkEndsAt: ends.length ? Math.max(...ends) : null,
          byEmail: mailEnabled(),
          access: list.map((s) => item(s, null)),
        };
      })
      .sort((a, b) => a.email.localeCompare(b.email)),
    links: listShares({}).filter((s) => s.kind === "link").map((s) => publicShare(s, ctx.origin)),
  };
});

route("POST", "/people/:id/reset-link", async (ctx) => {
  requireOwner(ctx.principal);
  const user = getUser(Number(ctx.params.id));
  if (!user || user.role !== "guest") throw notFound("That person isn't a guest here.");
  const url = `${ctx.origin}/reset/${createResetLink(user.id)}`;
  const emailed = await sendMail(user.email, "Reset your password", `Set a new password here (the link works for 7 days):\n${url}`);
  logActivity(ctx.principal, "people.reset-link", null, null, { user: user.email });
  return { url, emailed };
});

route("DELETE", "/people/:id", (ctx) => {
  requireOwner(ctx.principal);
  const user = getUser(Number(ctx.params.id));
  if (!user || user.role !== "guest") throw notFound("That person isn't a guest here.");
  // Their shares go with them (on delete cascade), so each live one is written to Activity first.
  const live = getDb().prepare("select * from shares where user_id = ? and stopped_at is null and ends_at > ?").all(user.id, now()) as ShareRow[];
  tx(() => {
    for (const s of live) logActivity(ctx.principal, "share.stop", s.bucket_id, s.target, { reason: "person removed", email: user.email });
    destroyUserSessions(user.id);
    getDb().prepare("delete from users where id = ?").run(user.id);
    logActivity(ctx.principal, "people.remove", null, null, { user: user.email });
  });
  return { ok: true };
});

function timeParam(ctx: Ctx, name: "from" | "to") {
  const raw = ctx.query.get(name);
  if (raw === null || raw === "") return undefined;
  const ms = Number(raw);
  // Beyond 8.64e15 ms a JavaScript Date is invalid and date formatting throws.
  if (!/^\d{1,16}$/.test(raw) || ms > 8_640_000_000_000_000) throw badRequest(`The ${name === "from" ? "start" : "end"} of the date range isn't a valid time.`, "invalid_range");
  return ms;
}

function activityFilter(ctx: Ctx) {
  const from = timeParam(ctx, "from");
  const to = timeParam(ctx, "to");
  if (from !== undefined && to !== undefined && from > to) throw badRequest("The date range starts after it ends.", "invalid_range");
  return {
    before: Number(ctx.query.get("before")) || undefined,
    userId: Number(ctx.query.get("user")) || undefined,
    actor: ctx.query.get("actor") || undefined,
    action: ctx.query.get("action") || undefined,
    from,
    to,
  };
}

function csvName(from: number | undefined, to: number | undefined) {
  if (from === undefined && to === undefined) return "drey-activity.csv";
  const day = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: getSettings().timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
  return `drey-activity-${from === undefined ? "start" : day(from)}-to-${day(to ?? now())}.csv`;
}

route("GET", "/activity", (ctx) => {
  const owner = requireOwner(ctx.principal);
  const actors = getDb().prepare("select distinct actor from activity order by actor collate nocase").all() as { actor: string }[];
  const items = listActivity({ ...activityFilter(ctx), limit: 100 }).map((r) => ({ ...r, mine: r.user_id === owner.id }));
  return { items, actors: actors.map((a) => a.actor) };
});

route("GET", "/activity.csv", (ctx) => {
  requireOwner(ctx.principal);
  const filter = activityFilter(ctx);
  const rows = listActivity({ ...filter, limit: 50_000 });
  const cell = (v: unknown) => {
    const t = v == null ? "" : String(v);
    return /[",\n]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t;
  };
  const lines = [["time", "who", "action", "bucket", "path", "source", "detail"].join(",")];
  for (const r of rows) lines.push([formatInZone(r.at), r.actor, r.action, r.bucket_name, r.key, r.source, r.detail].map(cell).join(","));
  return new Response(lines.join("\n") + "\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${csvName(filter.from, filter.to)}"`, "Cache-Control": "no-store" },
  });
});

route("GET", "/settings", (ctx) => {
  const owner = requireOwner(ctx.principal);
  return {
    settings: getSettings(),
    owner: publicUser(owner),
    ownerPasskeys: passkeyCount(owner.id),
    environment: {
      publicUrl: publicUrl(ctx.origin),
      publicUrlFromEnv: !!process.env.DREY_PUBLIC_URL,
      hosting: hosting(),
      mail: mailEnabled(),
      mailFromEnv: !!process.env.SMTP_URL,
      ffmpeg: hasTool("ffmpeg"),
      ffprobe: hasTool("ffprobe"),
      pdftoppm: hasTool("pdftoppm"),
      pdftotext: hasTool("pdftotext"),
      tesseract: hasTool("tesseract"),
      thumbnails: thumbnailsEnabled(),
      thumbnailBytes: thumbnailDiskUse(),
      setupDone: getMeta("setup_done") === "1",
    },
    content: contentStats(),
    index: getDb().prepare("select count(*) as objects, (select max(last_rebuild_at) from buckets) as lastRebuild from objects").get(),
    timeZones: Intl.supportedValuesOf("timeZone"),
  };
});

route("POST", "/settings/time-zone/adopt", (ctx) => {
  requireOwner(ctx.principal);
  const adopted = adoptTimeZone(str(ctx.body.timeZone));
  return { adopted, timeZone: getSettings().timeZone };
});

route("PATCH", "/settings", (ctx) => {
  const owner = requireOwner(ctx.principal);
  const b = ctx.body;
  const addons = (b.addons ?? {}) as Record<string, unknown>;
  const passkeys = (b.passkeys ?? {}) as Record<string, unknown>;
  if (passkeys.owner === true && passkeyCount(owner.id) === 0) throw badRequest("Add a passkey to your account before requiring one.");
  const before = getSettings();
  const mail = b.mail as Record<string, unknown> | undefined;
  const s = updateSettings(
    {
      dreyName: b.dreyName === undefined ? undefined : str(b.dreyName),
      timeZone: b.timeZone === undefined ? undefined : str(b.timeZone),
      sessionDays: b.sessionDays === undefined ? undefined : num(b.sessionDays),
      reminders: b.reminders === undefined ? undefined : b.reminders === true,
      passkeys: {
        owner: passkeys.owner === undefined ? undefined : passkeys.owner === true,
        guests: passkeys.guests === undefined ? undefined : passkeys.guests === true,
      },
      mail: mail
        ? {
            host: mail.host === undefined ? undefined : str(mail.host),
            port: mail.port === undefined ? undefined : num(mail.port),
            user: mail.user === undefined ? undefined : str(mail.user),
            from: mail.from === undefined ? undefined : str(mail.from),
            secure: mail.secure === undefined ? undefined : mail.secure === true,
            password: mail.password === undefined ? undefined : mail.password === null ? null : str(mail.password),
          }
        : undefined,
      addons: {
        search: addons.search === undefined ? undefined : addons.search === true,
        searchPaused: addons.searchPaused === undefined ? undefined : addons.searchPaused === true,
        searchTypes: Array.isArray(addons.searchTypes) ? (addons.searchTypes as never[]) : undefined,
        searchBuckets: addons.searchBuckets === undefined ? undefined : Array.isArray(addons.searchBuckets) ? (addons.searchBuckets as unknown[]).map(Number) : null,
        posters: addons.posters === undefined ? undefined : addons.posters === true,
      },
    },
    encrypt,
  );
  if (before.addons.search && !s.addons.search) clearContentIndex();
  if (addons.searchTypes !== undefined || addons.searchBuckets !== undefined) reconsiderSkipped();
  const logged = { ...b, mail: mail ? { ...mail, password: mail.password ? "•••" : mail.password } : undefined };
  logActivity(ctx.principal, "settings.update", null, null, logged);
  return { settings: s };
});

route("POST", "/settings/test-email", async (ctx) => {
  const owner = requireOwner(ctx.principal);
  const to = str(ctx.body.to) || owner.email;
  const error = await testMail(to);
  if (error) throw badRequest(`The test email failed: ${error}`);
  return { ok: true, to };
});

route("POST", "/addons/search/reindex", (ctx) => {
  requireOwner(ctx.principal);
  if (!getSettings().addons.search) throw badRequest("Turn on the Search add-on first.");
  clearContentIndex();
  return { content: contentStats() };
});

route("POST", "/thumbnails/clear", (ctx) => {
  requireOwner(ctx.principal);
  clearThumbnails();
  logActivity(ctx.principal, "settings.clear-thumbnails");
  return { bytes: thumbnailDiskUse() };
});

route("GET", "/tokens", (ctx) => {
  requireOwner(ctx.principal);
  const rows = getDb()
    .prepare("select t.id, t.name, t.role, t.bucket_id, b.name as bucket_name, t.prefix, t.created_at, t.last_used_at from api_tokens t left join buckets b on b.id = t.bucket_id where t.revoked_at is null order by t.created_at desc")
    .all();
  return { tokens: rows };
});

route("POST", "/tokens", (ctx) => {
  requireOwner(ctx.principal);
  const name = str(ctx.body.name).trim();
  if (!name) throw badRequest("Name the token, like “backup-script”.");
  const role = str(ctx.body.role);
  if (!["viewer", "uploader", "editor"].includes(role)) throw badRequest("Pick Viewer, Uploader or Editor.");
  const bucketId = ctx.body.bucket ? num(ctx.body.bucket) : null;
  if (bucketId) getBucket(bucketId);
  const rawPrefix = str(ctx.body.prefix);
  const prefix = bucketId ? normalizePrefix(rawPrefix) : "";
  const token = "drey_" + randomToken(30);
  getDb()
    .prepare("insert into api_tokens (name, token_hash, role, bucket_id, prefix, created_at) values (?, ?, ?, ?, ?, ?)")
    .run(name.slice(0, 80), sha256(token), role, bucketId, prefix, now());
  logActivity(ctx.principal, "token.create", bucketId, prefix || null, { name, role });
  return { token };
});

route("DELETE", "/tokens/:id", (ctx) => {
  requireOwner(ctx.principal);
  getDb().prepare("update api_tokens set revoked_at = ? where id = ?").run(now(), Number(ctx.params.id));
  logActivity(ctx.principal, "token.revoke", null, null, { id: Number(ctx.params.id) });
  return { ok: true };
});
