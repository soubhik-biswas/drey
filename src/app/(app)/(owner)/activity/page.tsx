"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatDateTime, formatTime, ROLE_LABEL } from "@/client/format";
import { Badge, Banner, Button, EmptyState, PageHeader, Select, SkeletonRows, Table, TableCell, TableRow } from "@/components/ui";
import { PathText } from "@/components/admin/PathText";
import { dayHeading } from "@/components/admin/rows";

type Row = { id: number; at: number; actor: string; action: string; bucket_name: string | null; key: string | null; detail: string | null; source: string | null };

const LABELS: Record<string, string> = {
  "setup.owner": "finished setup",
  "auth.signin": "signed in",
  "auth.password": "changed their password",
  "passkey.add": "added a passkey",
  "auth.signout-device": "signed out a device",
  "auth.signout-others": "signed out their other devices",
  "bucket.connect": "connected storage",
  "bucket.disconnect": "disconnected storage",
  "bucket.credentials": "changed the sign-in details for",
  "bucket.cors": "set up browser access for",
  "bucket.versioning": "turned on versioning for",
  "bucket.scan": "started a scan of",
  "bucket.rebuild": "rebuilt the index of",
  "bucket.unreachable": "lost access to",
  "bucket.reachable": "got access back to",
  "scan.found": "found changes made outside Drey in",
  "folder.create": "made a folder",
  "file.upload": "uploaded",
  "file.move": "moved",
  "file.copy": "copied",
  "file.rename": "renamed",
  "file.delete": "deleted",
  "file.undelete": "restored",
  "file.purge": "deleted forever",
  "file.restore-archive": "started bringing back from Archive",
  "share.invite": "shared",
  "share.link": "made a link to",
  "share.update": "changed a share on",
  "share.stop": "stopped sharing",
  "share.pause": "paused the link to",
  "share.resume": "resumed the link to",
  "share.resend": "resent an invite to",
  "invite.accept": "accepted an invite to",
  "link.open": "opened",
  "link.unlock": "unlocked",
  "link.download": "downloaded from",
  "people.reset-link": "made a password reset link",
  "people.remove": "removed a guest",
  "settings.update": "changed settings",
  "settings.clear-thumbnails": "cleared thumbnails",
  "token.create": "made an API token",
  "token.revoke": "revoked an API token",
};

const ACTIONS: [string, string][] = [
  ["", "All actions"],
  ["file.", "Files"],
  ["share.", "Sharing"],
  ["link.", "Links"],
  ["auth.", "Sign-ins"],
  ["bucket.", "Storage"],
  ["scan.", "Scans"],
  ["people.", "People"],
];

const COLUMNS = "88px minmax(0,1fr) 100px";
const PHONE_COLUMNS = "64px minmax(0,1fr)";

function describe(r: Row): string {
  let d: Record<string, unknown> = {};
  try {
    d = r.detail ? JSON.parse(r.detail) : {};
  } catch {}
  const bits: string[] = [];
  if (typeof d.count === "number") bits.push(`${d.count} file${d.count === 1 ? "" : "s"}`);
  if (typeof d.added === "number") bits.push(`${d.added} added, ${d.removed} removed`);
  if (d.role) bits.push(ROLE_LABEL[String(d.role)] ?? String(d.role));
  if (d.email) bits.push(`with ${d.email}`);
  if (d.code) bits.push(String(d.code));
  if (typeof d.device === "string") bits.push(d.device);
  if (typeof d.devices === "number") bits.push(`${d.devices} device${d.devices === 1 ? "" : "s"}`);
  if (d.dest !== undefined) bits.push(`to ${d.dest || "/"}`);
  return bits.join(" · ");
}

export default function ActivityPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [actors, setActors] = useState<string[]>([]);
  const [action, setAction] = useState("");
  const [actor, setActor] = useState("");
  const [more, setMore] = useState(true);
  const [error, setError] = useState<{ message: string; before?: number } | null>(null);
  const [loading, setLoading] = useState<"first" | "more" | null>("first");
  const query = (before?: number) => new URLSearchParams({ ...(before ? { before: String(before) } : {}), ...(action ? { action } : {}), ...(actor ? { actor } : {}) });

  async function load(before?: number) {
    setLoading(before ? "more" : "first");
    try {
      const r = await api<{ items: Row[]; actors: string[] }>(`/activity?${query(before)}`);
      setRows((prev) => (before ? [...prev, ...r.items] : r.items));
      setActors(r.actors);
      setMore(r.items.length === 100);
      setError(null);
    } catch (e) {
      setError({ message: errorText(e), before });
    } finally {
      setLoading(null);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action, actor]);

  const days = new Map<string, Row[]>();
  for (const r of rows) days.set(dayHeading(r.at), [...(days.get(dayHeading(r.at)) ?? []), r]);
  const filtered = !!(action || actor);

  return (
    <div className="mx-auto w-full max-w-[1120px] pb-8">
      <PageHeader
        title="Activity"
        description="Every change made through Drey, by people, links, API tokens and the worker, kept for 365 days. Changes made straight in your storage show up as found by a scan, without a name."
      />

      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex min-w-0 items-center gap-2">
          <label htmlFor="activity-who" className="text-small font-semibold text-ink">
            Who
          </label>
          <Select id="activity-who" size="sm" value={actor} onChange={(e) => setActor(e.target.value)}>
            <option value="">Anyone</option>
            {actors.map((a) => (
              <option key={a} value={a}>
                {a}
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
        {filtered && (
          <Button size="sm" variant="ghost" icon="close" onClick={() => (setActor(""), setAction(""))}>
            Clear filters
          </Button>
        )}
        <span className="flex-1" />
        <Button size="sm" icon="export-file" href={`/api/v1/activity.csv?${query()}`} external>
          Export as CSV
        </Button>
      </div>

      {error && (
        <Banner
          tone="bad"
          className="mb-4"
          action={
            <Button size="sm" icon="refresh" onClick={() => load(error.before)}>
              Try again
            </Button>
          }
        >
          {error.message}
        </Banner>
      )}

      {loading === "first" && !rows.length && <SkeletonRows rows={6} label="Loading activity" />}

      {!loading && !error && !rows.length && (
        <EmptyState
          size="compact"
          pose={filtered ? "searching" : "sleeping"}
          drawKey="activity"
          title={filtered ? "Nothing matches these filters" : "Nothing has happened yet"}
          description={filtered ? "Try another person or kind of action." : "Uploads, shares and sign-ins show up here as they happen."}
        />
      )}

      <div className="flex flex-col gap-6">
        {[...days].map(([day, list]) => (
          <section key={day} aria-label={day} className="motion-safe:animate-rise-in">
            <h2 className="mb-2 text-label tracking-[0.06em] text-muted uppercase">{day}</h2>
            <Table label={`Activity, ${day}`}>
              {list.map((r, i) => {
                const where = r.bucket_name ? `${r.bucket_name}/${r.key ?? ""}` : (r.key ?? "");
                const detail = describe(r);
                const source = r.source ?? "web";
                return (
                  <TableRow key={r.id} columns={COLUMNS} phoneColumns={PHONE_COLUMNS} className={i === 0 ? "border-t-0 py-2.5" : "py-2.5"}>
                    <TableCell muted className="text-small whitespace-nowrap">
                      <time dateTime={new Date(r.at).toISOString()} title={formatDateTime(r.at)}>
                        {formatTime(r.at)}
                      </time>
                    </TableCell>
                    <TableCell>
                      <p className="text-body text-ink">
                        <b className="font-semibold">{r.actor}</b> {LABELS[r.action] ?? r.action} {where && <PathText path={where} className="text-small" />}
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
          <Button type="button" icon="clock" loading={loading === "more"} onClick={() => load(rows[rows.length - 1].id)}>
            {loading === "more" ? "Loading older" : "Show older"}
          </Button>
        </div>
      )}
    </div>
  );
}
