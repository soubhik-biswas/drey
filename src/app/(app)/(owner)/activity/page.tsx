"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { actorLabel, sourceLabel } from "@/client/activity-labels";
import { activityLine, manyStorages } from "@/client/activity-sentence";
import { api, errorText } from "@/client/api";
import { formatDateTime, formatDay, formatTime, plural, ROLE_LABEL } from "@/client/format";
import { Badge, Banner, Button, EmptyState, PageHeader, Select, Table, TableCell, TableRow } from "@/components/ui";
import { ActivityBodySkeleton, ActivityRowsSkeleton } from "./loading";
import { PathText } from "@/components/admin/PathText";
import { dayHeading } from "@/components/admin/rows";

type Row = { id: number; at: number; actor: string; action: string; bucket_name: string | null; key: string | null; detail: string | null; source: string | null; mine?: boolean };

const LABELS: Record<string, string> = {
  "setup.owner": "finished setup",
  "auth.signin": "signed in",
  "auth.password": "changed their password",
  "passkey.add": "added a passkey",
  "auth.signout-device": "signed out a device",
  "auth.signout-others": "signed out their other devices",
  "two-step.on": "turned on two-step sign-in",
  "two-step.off": "turned off two-step sign-in",
  "two-step.codes": "made new recovery codes",
  "two-step.reset": "turned off two-step sign-in for someone",
  "two-step.exempt": "exempted someone from the two-step policy",
  "two-step.exempt-end": "put someone back under the two-step policy",
  "settings.two-step": "changed the two-step policy",
  "bucket.connect": "connected storage",
  "bucket.disconnect": "disconnected storage",
  "bucket.credentials": "changed the sign-in details for",
  "bucket.moved": "changed the storage address of",
  "bucket.cors": "set up browser access for",
  "bucket.versioning": "turned on Keep deleted files for",
  "bucket.scan": "started a scan of",
  "bucket.rebuild": "rebuilt the index of",
  "bucket.unreachable": "lost access to",
  "bucket.reachable": "got access back to",
  "scan.found": "found changes made outside Drey in",
  "folder.create": "made a folder",
  "folder.look": "changed the colour or emoji of",
  "file.upload": "uploaded",
  "file.move": "moved",
  "file.copy": "copied",
  "file.rename": "renamed",
  "file.edit": "edited",
  "file.edit-copy": "saved an edited copy as",
  "file.delete": "deleted",
  "file.undelete": "restored",
  "file.purge": "deleted forever",
  "file.restore-archive": "started bringing back from Archive",
  "file.lock": "locked",
  "file.storage-class": "changed where it keeps",
  "storage.rule": "set a storage rule on",
  "storage.rule-removed": "removed the storage rule on",
  "delete.paused": "was paused deleting from",
  "delete.approved": "let a paused deletion go ahead",
  "delete.declined": "kept the files in a paused deletion",
  "storage.move-request": "asked you to OK a storage move for",
  "storage.move-approved": "said yes to a storage move for",
  "storage.move-declined": "said no to a storage move for",
  "storage.move-cancelled": "cancelled a storage move request for",
  "vault.upgrade": "updated an older file in the vault",
  "currency.update": "changed the display currency",
  "share.invite": "shared",
  "share.link": "made a link to",
  "share.update": "changed a share on",
  "share.stop": "ended sharing",
  "share.pause": "paused the link to",
  "share.resume": "resumed the link to",
  "share.resend": "resent an invite to",
  "share.invite-link": "made another invite link for",
  "share.request": "asked for files in",
  "share.request-update": "changed a file request for",
  "share.request-stop": "closed a file request for",
  "request.upload": "sent a file through a file request",
  "request.received": "finished sending files to",
  "invite.accept": "accepted an invite to",
  "link.open": "opened",
  "link.unlock": "unlocked",
  "link.download": "downloaded from",
  "album.link": "made a link to an album",
  "album.link-update": "changed an album link",
  "album.link-stop": "stopped an album link",
  "album.unlock": "unlocked a shared album",
  "album.download": "downloaded from a shared album",
  "album.delete": "deleted an album",
  "album.contribute": "added photos to an album",
  "album.adding": "changed who can add to an album",
  "album.people-add": "shared an album with someone",
  "album.people-remove": "ended sharing an album with someone",
  "album.contributor-remove": "removed someone’s photos from an album",
  "album.invite-accept": "joined a shared album",
  "people.reset-link": "made a password reset link",
  "people.remove": "removed a guest",
  "settings.update": "changed settings",
  "settings.clear-thumbnails": "cleared thumbnails",
  "token.create": "made an API token",
  "token.revoke": "revoked an API token",
  "link.report": "reported a link to",
  "access.request": "asked for access to",
  "access.approve": "said yes to a request for",
  "access.decline": "said no to a request for",
  "access.review": "finished an access review",
  "access.end-unused": "ended unused shares",
  "access.review-snooze": "put off the access review",
  "access.block": "blocked an address",
  "access.unblock": "unblocked an address",
  "budget.near": "noticed the cost estimate is near the monthly budget",
  "budget.over": "noticed the cost estimate is over the monthly budget",
  "protection.update": "changed protection settings",
  "backup.create": "backed up Drey's records",
  "backup.settings": "changed backup settings",
  "drill.start": "started a rebuild drill",
  "drill.run": "finished a rebuild drill",
  "vault.create": "made the vault",
  "vault.rename": "renamed the vault",
  "vault.delete": "deleted the vault",
  "vault.add": "added a file to the vault",
  "vault.remove": "removed a file from the vault",
  "vault.passphrase": "changed the passphrase of the vault",
  "vault.recovery": "made a new recovery kit for the vault",
  "tag.create": "made a tag in",
  "tag.rename": "renamed a tag in",
  "tag.colour": "changed a tag colour in",
  "tag.delete": "deleted a tag in",
  "tag.file": "changed the tags on",
  "place.rename": "renamed a place",
  "place.hide": "hid a place",
  "place.show": "showed a place again",
  "place.remove-location": "removed the location from photos at a place",
  "vault.file-rename": "renamed a file in the vault",
  "zip.unpack": "unpacked",
  "drey.update": "started updating Drey",
  "drey.update-schedule": "scheduled a Drey update",
  "drey.update-cancel": "cancelled the scheduled Drey update",
  "drey.update-start": "started the scheduled Drey update",
  "drey.update-done": "finished updating Drey",
  "drey.update-failed": "saw a Drey update fail",
};

const ACTIONS: [string, string][] = [
  ["", "All actions"],
  ["file.", "Files"],
  ["share.", "Sharing"],
  ["link.", "Links"],
  ["album.", "Albums"],
  ["request.", "File requests"],
  ["auth.", "Sign-ins"],
  ["bucket.", "Storage"],
  ["scan.", "Scans"],
  ["people.", "People"],
  ["access.", "Access"],
  ["vault.", "Vault"],
  ["tag.", "Tags"],
  ["place.", "Places"],
];

type Range = "today" | "7d" | "30d" | "all";

const RANGES: [Range, string][] = [
  ["today", "Today"],
  ["7d", "Last 7 days"],
  ["30d", "Last 30 days"],
  ["all", "All time"],
];

const RANGE_DAYS: Record<Range, number | null> = { today: 0, "7d": 6, "30d": 29, all: null };

function parseRange(value: string | null): Range {
  return RANGES.find(([r]) => r === value)?.[0] ?? "all";
}

function rangeStart(range: Range, now = Date.now()): number | undefined {
  const days = RANGE_DAYS[range];
  if (days === null) return undefined;
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - days).getTime();
}

function rangeText(range: Range, from: number | undefined): string {
  if (from === undefined) return "Showing everything from the last 365 days";
  if (range === "today") return `Showing today, ${formatDay(from)}`;
  return `Showing ${formatDay(from)} to today`;
}

function setRangeInUrl(range: Range) {
  const q = new URLSearchParams(window.location.search);
  if (range === "all") q.delete("range");
  else q.set("range", range);
  const s = q.toString();
  window.history.replaceState(null, "", `${window.location.pathname}${s ? `?${s}` : ""}`);
}

const COLUMNS = "88px minmax(0,1fr) 200px";
const PHONE_COLUMNS = "64px minmax(0,1fr)";

function describe(r: Row): string {
  let d: Record<string, unknown> = {};
  try {
    d = r.detail ? JSON.parse(r.detail) : {};
  } catch {}
  const bits: string[] = [];
  if (typeof d.count === "number") bits.push(plural(d.count, "file"));
  if (typeof d.added === "number") bits.push(`${d.added} added, ${d.removed} removed`);
  if (d.role) bits.push(ROLE_LABEL[String(d.role)] ?? String(d.role));
  if (d.email) bits.push(`with ${d.email}`);
  if (typeof d.group === "string") bits.push(`with ${d.group}`);
  if (r.action === "share.stop" && typeof d.reason === "string") bits.push(d.reason);
  if (typeof d.album === "string") bits.push(`“${d.album}”`);
  if (d.code) bits.push(String(d.code));
  if (typeof d.device === "string") bits.push(d.device);
  if (typeof d.devices === "number") bits.push(plural(d.devices, "device"));
  if (d.dest !== undefined) bits.push(`to ${d.dest || "/"}`);
  if (typeof d.tag === "string") bits.push(typeof d.from === "string" ? `“${d.from}” to “${d.tag}”` : `“${d.tag}”`);
  const names = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => `“${x}”`) : []);
  if (names(d.tagged).length) bits.push(`added ${names(d.tagged).join(", ")}`);
  if (names(d.untagged).length) bits.push(`removed ${names(d.untagged).join(", ")}`);
  if (typeof d.place === "string") bits.push(typeof d.to === "string" && r.action === "place.rename" ? `“${d.place}” to “${d.to}”` : `“${d.place}”`);
  return bits.join(" · ");
}

export default function ActivityPage() {
  return (
    <div className="page-wide pb-8">
      <PageHeader
        title="Activity"
        description="Every change made through Drey, by people, links, API tokens and the worker, kept for 365 days. Changes made straight in your storage show up as found by a scan, without a name."
      />
      <Suspense fallback={<ActivityBodySkeleton label="Loading activity" />}>
        <Activity />
      </Suspense>
    </div>
  );
}

function Activity() {
  const range = parseRange(useSearchParams().get("range"));
  const [rows, setRows] = useState<Row[]>([]);
  const [actors, setActors] = useState<string[]>([]);
  const [action, setAction] = useState("");
  const [actor, setActor] = useState("");
  // Set after mount: the range starts at midnight in the browser's time zone, like the day headings.
  const [since, setSince] = useState<{ range: Range; from?: number } | null>(null);
  const [more, setMore] = useState(true);
  const [error, setError] = useState<{ message: string; before?: number } | null>(null);
  const [loading, setLoading] = useState<"first" | "more" | null>("first");
  const request = useRef(0);
  const query = (from: number | undefined, before?: number) =>
    new URLSearchParams({
      ...(before ? { before: String(before) } : {}),
      ...(action ? { action } : {}),
      ...(actor ? { actor } : {}),
      ...(from !== undefined ? { from: String(from) } : {}),
    });

  async function load(before?: number) {
    const id = ++request.current;
    const from = before ? since?.from : rangeStart(range);
    if (!before) setSince({ range, from });
    setLoading(before ? "more" : "first");
    try {
      const r = await api<{ items: Row[]; actors: string[] }>(`/activity?${query(from, before)}`);
      if (id !== request.current) return;
      setRows((prev) => (before ? [...prev, ...r.items] : r.items));
      setActors(r.actors);
      setMore(r.items.length === 100);
      setError(null);
    } catch (e) {
      if (id === request.current) setError({ message: errorText(e), before });
    } finally {
      if (id === request.current) setLoading(null);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action, actor, range]);

  const days = new Map<string, Row[]>();
  for (const r of rows) days.set(dayHeading(r.at), [...(days.get(dayHeading(r.at)) ?? []), r]);
  const filtered = !!(action || actor || range !== "all");
  const several = manyStorages(rows);

  return (
    <>
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex min-w-0 items-center gap-2">
          <label htmlFor="activity-who" className="text-small font-semibold text-ink">
            Who
          </label>
          <Select id="activity-who" size="sm" value={actor} onChange={(e) => setActor(e.target.value)}>
            <option value="">Anyone</option>
            {actors.map((a) => (
              <option key={a} value={a}>
                {actorLabel(a, a === "Worker" ? "worker" : null)}
              </option>
            ))}
          </Select>
        </span>
        <span className="flex min-w-0 items-center gap-2">
          <label htmlFor="activity-action" className="text-small font-semibold text-ink">
            Action
          </label>
          <Select id="activity-action" size="sm" value={action} onChange={(e) => setAction(e.target.value)}>
            {ACTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </span>
        <span className="flex min-w-0 items-center gap-2">
          <label htmlFor="activity-range" className="text-small font-semibold text-ink">
            Date range
          </label>
          <Select id="activity-range" size="sm" value={range} onChange={(e) => setRangeInUrl(parseRange(e.target.value))}>
            {RANGES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </span>
        {filtered && (
          <Button size="sm" variant="ghost" icon="close" onClick={() => (setActor(""), setAction(""), setRangeInUrl("all"))}>
            Clear filters
          </Button>
        )}
        <span className="flex-1" />
        <Button size="sm" icon="export-file" href={`/api/v1/activity.csv?${query(since?.from)}`} external>
          Export as CSV
        </Button>
      </div>

      <p className="mb-4 min-h-[18px] text-small text-muted" aria-live="polite">
        {since && rangeText(since.range, since.from)}
      </p>

      {error && (
        <Banner
          tone="bad"
          className="mb-4"
          action={
            <Button size="sm" icon="refresh" loading={loading !== null} onClick={() => load(error.before)}>
              Try again
            </Button>
          }
        >
          {error.message}
        </Banner>
      )}

      {loading === "first" && !rows.length && !error && <ActivityRowsSkeleton label="Loading activity" />}

      {!loading && !error && !rows.length && (
        <EmptyState
          size="compact"
          pose={filtered ? "searching" : "sleeping"}
          drawKey="activity"
          title={filtered ? "Nothing matches these filters" : "Nothing has happened yet"}
          description={filtered ? range !== "all" ? "Try another person, kind of action or a longer date range." : "Try another person or kind of action." : "Uploads, shares and sign-ins show up here as they happen."}
        />
      )}

      <div aria-busy={(loading === "first" && rows.length > 0) || undefined} className="busy-dim flex flex-col gap-6">
        {[...days].map(([day, list]) => (
          <section key={day} aria-label={day} className="motion-safe:animate-rise-in">
            <h2 className="mb-2 text-label tracking-[0.06em] text-muted uppercase">{day}</h2>
            <Table label={`Activity, ${day}`}>
              {list.map((r, i) => {
                const line = activityLine(r, LABELS[r.action] ?? r.action, several);
                const detail = describe(r);
                const source = sourceLabel(r.source, !!r.mine);
                return (
                  <TableRow key={r.id} columns={COLUMNS} phoneColumns={PHONE_COLUMNS} className={i === 0 ? "border-t-0 py-2.5" : "py-2.5"}>
                    <TableCell muted className="text-small whitespace-nowrap">
                      <time dateTime={new Date(r.at).toISOString()} title={formatDateTime(r.at)}>
                        {formatTime(r.at)}
                      </time>
                    </TableCell>
                    <TableCell>
                      <p className="text-body text-ink">
                        <b className="font-semibold">{actorLabel(r.actor, r.source)}</b> {line.verb} {line.path && <PathText path={line.path} className="text-small" />}
                        {line.tail && ` ${line.tail}`}
                      </p>
                      <p className={detail ? "mt-0.5 text-small text-muted" : "mt-0.5 text-small text-muted md:hidden"}>
                        {detail}
                        <span className="md:hidden">
                          {detail ? " · " : ""}
                          {source}
                        </span>
                      </p>
                    </TableCell>
                    <TableCell hideOnPhone align="end">
                      <Badge>{source}</Badge>
                    </TableCell>
                  </TableRow>
                );
              })}
            </Table>
          </section>
        ))}
      </div>

      {more && rows.length > 0 && (
        <div className="mt-6 flex justify-center">
          <Button type="button" icon="clock" loading={loading === "more"} disabled={loading === "first"} onClick={() => load(rows[rows.length - 1].id)}>
            {loading === "more" ? "Loading older" : "Show older"}
          </Button>
        </div>
      )}
    </>
  );
}
