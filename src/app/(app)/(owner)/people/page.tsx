"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api, errorText } from "@/client/api";
import { formatDate, formatDateTime, plural } from "@/client/format";
import { ShareDialog, type Share } from "@/components/ShareDialog";
import { CopyLink } from "@/components/sharing/CopyLink";
import { inviteLinkLife, inviteLinkText, inviteLinkTitle, isOver, type InviteLinkResult } from "@/components/sharing/text";
import {
  Avatar,
  Badge,
  Banner,
  Button,
  EmptyState,
  Fab,
  InlinePanel,
  PageHeader,
  Table,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
  useWideScreen,
} from "@/components/ui";
import { PeopleSkeleton } from "./loading";
import { exitRows, seenLabel } from "@/components/admin/rows";
import { GroupsSection } from "@/components/admin/GroupsSection";
import { FolderChoice } from "@/components/sharing/FolderChoice";
import { folderName } from "@/components/sharing/folder-choice";
import { StorageField, useBuckets } from "@/components/sharing/AccessFields";
import { AccessTree } from "@/components/sharing/AccessTree";
import { GiveAccess } from "@/components/sharing/GiveAccess";
import type { AccessItem } from "@/components/sharing/access-tree";

type Group = { id: number; name: string };
type Person = { id: number; email: string; name: string; createdAt: number; lastSeenAt: number | null; signIn: string; status: string; groups: Group[]; access: AccessItem[] };
type Invite = { email: string; createdAt: number; linkEndsAt: number | null; byEmail: boolean; access: AccessItem[] };
type Data = { owner: { name: string; email: string; lastSeenAt: number | null; signIn: string }; people: Person[]; invites: Invite[]; links: Share[] };

const liveOf = (items: AccessItem[]) => items.filter((a) => !isOver(a));

const COLUMNS = "minmax(0,1fr) 150px 90px 160px 130px 112px";
const TABLET_COLUMNS = "minmax(0,1fr) 110px 130px 112px";
const PHONE_COLUMNS = "minmax(0,1fr) auto";
const TABLET_GRID = "md:max-xl:grid-cols-(--cols-md)";
const TABLET_HIDE = "md:max-xl:hidden";

function InviteGuest({ onDone }: { onDone: () => void }) {
  const storage = useBuckets();
  const [picked, setPicked] = useState<number | null>(null);
  const [choice, setChoice] = useState<string | null>("");
  const [target, setTarget] = useState<string | null>(null);
  const bucket = picked ?? storage.buckets?.[0]?.id ?? null;
  const storageName = storage.buckets?.find((b) => b.id === bucket)?.name ?? "";
  if (target !== null && bucket) return <ShareDialog bucketId={bucket} target={target} targetName={folderName(target, storageName)} onClose={onDone} />;
  return (
    <form
      className="mb-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (choice !== null) setTarget(choice);
      }}
    >
      <InlinePanel
        title="Invite someone"
        description="Pick what to share first. You choose their email and role on the next step."
        icon="user-plus"
        onClose={onDone}
        footer={
          <>
            <Button type="button" onClick={onDone}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" iconEnd="chev-r" disabled={!bucket || choice === null}>
              Next
            </Button>
          </>
        }
      >
        <div className="grid gap-4 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)]">
          <StorageField {...storage} value={bucket} onChange={(id) => (setPicked(id), setChoice(""))} />
          <FolderChoice key={bucket ?? 0} bucketId={bucket} storageName={storageName} value={choice} onChange={setChoice} />
        </div>
      </InlinePanel>
    </form>
  );
}

function OwnerBadge() {
  return <span className="inline-flex h-[22px] items-center rounded-full bg-ink px-2 text-caption font-semibold text-paper">Owner</span>;
}

function PersonCell({ name, email, extra, tabletExtra, wrap }: { name: string; email: string; extra?: React.ReactNode; tabletExtra?: React.ReactNode; wrap?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <Avatar name={name || email} seed={email} size="md" decorative />
      <span className="flex min-w-0 flex-col">
        <span className={wrap ? "font-semibold text-ink [overflow-wrap:anywhere]" : "font-semibold text-ink ellipsis"} title={name || email}>
          {name || email}
        </span>
        {name && <span className="text-caption font-normal text-muted ellipsis">{email}</span>}
        {extra && <span className="mt-0.5 text-caption font-normal text-muted md:hidden">{extra}</span>}
        {tabletExtra && <span className="mt-0.5 hidden text-caption font-normal text-muted ellipsis md:max-xl:block">{tabletExtra}</span>}
      </span>
    </span>
  );
}

export default function PeoplePage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<{ message: string; retry: () => void } | null>(null);
  const [inviting, setInviting] = useState(false);
  const [reset, setReset] = useState<{ id: number; url: string; emailed: boolean } | null>(null);
  const [resent, setResent] = useState<Record<string, InviteLinkResult>>({});
  const [confirm, setConfirm] = useState<number | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  const load = () =>
    api<Data>("/people").then(
      (d) => (setData(d), setError(null)),
      (e) => setError({ message: errorText(e), retry: () => void load() }),
    );
  useEffect(() => {
    void load();
  }, []);

  const act = async (id: string, fn: () => Promise<unknown>) => {
    setError(null);
    setBusy(id);
    try {
      await fn();
    } catch (e) {
      setError({ message: errorText(e), retry: () => void act(id, fn) });
    } finally {
      setBusy(null);
    }
  };

  const toggle = (key: string) => (setOpen(open === key ? null : key), setConfirm(null), setCancelling(null));

  const removePerson = (p: Person) =>
    act("remove" + p.id, async () => {
      await api(`/people/${p.id}`, { method: "DELETE", body: {} });
      setConfirm(null);
      setOpen(null);
      toast.ok(`Removed ${p.name || p.email}`);
      exitRows(
        tableRef.current,
        (el) => el.dataset.exitRow === "u" + p.id,
        () => {
          flushSync(() => setData((d) => (d ? { ...d, people: d.people.filter((x) => x.id !== p.id) } : d)));
          void load();
        },
      );
    });

  const cancelInvite = (inv: Invite) =>
    act("cancel" + inv.email, async () => {
      for (const a of inv.access) await api(`/shares/${a.id}`, { method: "DELETE", body: {} });
      setCancelling(null);
      setOpen(null);
      toast.ok(`Cancelled the invite for ${inv.email}`);
      exitRows(
        tableRef.current,
        (el) => el.dataset.exitRow === "i:" + inv.email,
        () => {
          flushSync(() => setData((d) => (d ? { ...d, invites: d.invites.filter((x) => x.email !== inv.email) } : d)));
          void load();
        },
      );
    });

  const inviteLink = (inv: Invite, shareId: number, resend: boolean) =>
    act((resend ? "resend" : "copy") + inv.email, async () => {
      const r = await api<{ url: string; endsAt: number | null; emailed?: boolean }>(`/shares/${shareId}/${resend ? "resend" : "invite-link"}`, { body: {} });
      setResent((prev) => ({ ...prev, [inv.email]: { url: r.url, endsAt: r.endsAt, emailed: !!r.emailed, replaced: resend } }));
      void load();
    });

  const total = data ? 1 + data.people.length : 0;
  const nobody = data && !data.people.length && !data.invites.length;
  const wide = useWideScreen();

  return (
    <div className="page-wide pb-28 md:pb-8">
      <PageHeader
        title="People"
        description={data ? `${plural(total, "person", "people")} · guests only see what you share with them. You're the only owner.` : "Guests only see what you share with them. You're the only owner."}
        actions={
          !inviting &&
          confirm === null &&
          wide !== false && (
            <Button variant="primary" icon="user-plus" className="max-md:hidden" onClick={() => setInviting(true)}>
              Invite someone
            </Button>
          )
        }
      />
      {!inviting && confirm === null && wide !== true && <Fab icon="user-plus" label="Invite someone" onClick={() => setInviting(true)} />}

      {data && (
        <dl className="mb-4 flex flex-wrap gap-x-6 gap-y-1 text-small text-muted">
          {[
            ["Guests", data.people.length],
            ["Waiting to accept", data.invites.length],
            ["Active links", data.links.filter((l) => l.status !== "paused").length],
          ].map(([label, n]) => (
            <div key={label} className="flex items-baseline gap-1.5">
              <dt>{label}</dt>
              <dd className="font-semibold text-ink">{n}</dd>
            </div>
          ))}
        </dl>
      )}

      {inviting && <InviteGuest onDone={() => (setInviting(false), load())} />}

      {error && (
        <Banner
          tone="bad"
          className="mb-4"
          action={
            <Button size="sm" icon="refresh" onClick={error.retry}>
              Try again
            </Button>
          }
        >
          {error.message}
        </Banner>
      )}

      {!data && !error && <PeopleSkeleton label="Loading people" />}

      {data && (
        <div ref={tableRef} style={{ "--cols-md": TABLET_COLUMNS } as React.CSSProperties}>
          <Table label="People">
            <TableHeader columns={COLUMNS} phoneColumns={PHONE_COLUMNS} className={`tracking-[0.06em] uppercase ${TABLET_GRID}`}>
              <TableHead>Person</TableHead>
              <TableHead hideOnPhone>Status</TableHead>
              <TableHead hideOnPhone className={TABLET_HIDE}>
                Shares
              </TableHead>
              <TableHead hideOnPhone>Last seen</TableHead>
              <TableHead hideOnPhone className={TABLET_HIDE}>
                Sign-in
              </TableHead>
              <TableHead align="end">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableHeader>

            <TableRow columns={COLUMNS} phoneColumns={PHONE_COLUMNS} className={`py-2.5 ${TABLET_GRID}`}>
              <TableCell>
                <PersonCell name={data.owner.name} email={data.owner.email} extra={`Owner · ${data.owner.signIn}`} tabletExtra={`Everything · ${data.owner.signIn}`} />
              </TableCell>
              <TableCell hideOnPhone>
                <OwnerBadge />
              </TableCell>
              <TableCell hideOnPhone muted className={TABLET_HIDE}>
                Everything
              </TableCell>
              <TableCell hideOnPhone muted>
                Now
              </TableCell>
              <TableCell hideOnPhone muted className={`ellipsis ${TABLET_HIDE}`}>
                {data.owner.signIn}
              </TableCell>
              <TableCell align="end">
                <Button size="sm" href="/account">
                  Your account
                </Button>
              </TableCell>
            </TableRow>

            {data.people.map((p) => {
              const key = "u" + p.id;
              const expanded = open === key;
              const who = p.name || p.email;
              const seen = p.lastSeenAt ? seenLabel(p.lastSeenAt) : "Never";
              const status = p.status === "active" ? "Guest" : "No active shares";
              const live = liveOf(p.access).length;
              const own = liveOf(p.access).filter((a) => !a.via).length;
              const shareCount = plural(live, "share");
              const groups = p.groups.map((g) => g.name).join(", ");
              return (
                <div key={p.id} data-exit-row={key}>
                  <TableRow columns={COLUMNS} phoneColumns={PHONE_COLUMNS} selected={expanded} className={`py-2.5 ${TABLET_GRID}`}>
                    <TableCell>
                      <PersonCell name={p.name} email={p.email} extra={`${status} · ${shareCount} · Seen ${seen.toLowerCase()}`} tabletExtra={`${shareCount} · ${p.signIn}`} />
                    </TableCell>
                    <TableCell hideOnPhone>{p.status === "active" ? <span className="text-ink">Guest</span> : <span className="text-muted">No active shares</span>}</TableCell>
                    <TableCell hideOnPhone muted className={TABLET_HIDE}>
                      {live}
                    </TableCell>
                    <TableCell hideOnPhone muted>
                      <span title={p.lastSeenAt ? formatDateTime(p.lastSeenAt) : undefined}>{seen}</span>
                    </TableCell>
                    <TableCell hideOnPhone muted className={`ellipsis ${TABLET_HIDE}`}>
                      {p.signIn}
                    </TableCell>
                    <TableCell align="end">
                      <Button size="sm" iconEnd={expanded ? "chev-d" : "chev-r"} aria-expanded={expanded} aria-controls={`person-${p.id}`} onClick={() => toggle(key)}>
                        Manage
                      </Button>
                    </TableCell>
                  </TableRow>
                  {expanded && (
                    <div role="row" id={`person-${p.id}`} className="border-t border-line bg-paper px-4 py-4 motion-safe:animate-rise-in max-sm:px-3">
                      <div role="cell" className="flex flex-col gap-5">
                        <section aria-label={`What ${who} can open`}>
                          <p className="mb-2 text-label tracking-[0.06em] text-muted uppercase">What {p.name || "they"} can open</p>
                          {p.access.length ? <AccessTree items={p.access} onChange={() => void load()} who={who} /> : <p className="text-small text-muted">Nothing shared with them right now.</p>}
                          {groups && (
                            <p className="mt-3 text-small text-muted">
                              In {groups}.{" "}
                              <a href="#groups" className="hit-area rounded-xs font-semibold text-link underline underline-offset-2">
                                Groups
                              </a>
                            </p>
                          )}
                        </section>

                        <GiveAccess email={p.email} who={who} access={p.access} onDone={() => void load()} />

                        {reset?.id === p.id && (
                          <Banner tone={reset.emailed ? "ok" : "info"} title={reset.emailed ? "Reset link emailed" : "Email isn't set up"}>
                            <p className="mb-2 text-small">It works for 7 days. {reset.emailed ? "You can also send it yourself:" : "Send this link to them yourself:"}</p>
                            <CopyLink url={reset.url} label="Reset link" title="Reset your password" />
                          </Banner>
                        )}

                        {confirm === p.id ? (
                          <InlinePanel
                            tone="bad"
                            title={`Remove ${who}?`}
                            description={`${own ? `Their ${own} ${own === 1 ? "share ends" : "shares end"} and they` : "They"}'re signed out straight away.${groups ? ` They leave ${groups}.` : ""} Files they added stay in your storage.`}
                            footer={
                              <>
                                <Button type="button" onClick={() => setConfirm(null)}>
                                  Keep {p.name || "them"}
                                </Button>
                                <Button type="button" variant="danger" icon="user" loading={busy === "remove" + p.id} onClick={() => removePerson(p)}>
                                  {busy === "remove" + p.id ? "Removing" : "Remove"}
                                </Button>
                              </>
                            }
                          />
                        ) : (
                          <div className="flex flex-wrap gap-2 max-sm:flex-col max-sm:items-stretch">
                            <Button
                              type="button"
                              size="sm"
                              icon="key-lock"
                              loading={busy === "reset" + p.id}
                              onClick={() => act("reset" + p.id, async () => setReset({ id: p.id, ...(await api<{ url: string; emailed: boolean }>(`/people/${p.id}/reset-link`, { body: {} })) }))}
                            >
                              Send reset link
                            </Button>
                            <Button type="button" size="sm" variant="ghost" icon="trash" className="sm:ml-auto" onClick={() => setConfirm(p.id)}>
                              Remove…
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {data.invites.map((inv, i) => {
              const key = "i:" + inv.email;
              const expanded = open === key;
              const live = liveOf(inv.access);
              const newest = live.reduce<AccessItem | null>((a, b) => (!a || b.createdAt > a.createdAt ? b : a), null);
              const shareCount = plural(live.length, "share");
              const life = live.length ? inviteLinkLife(inv.linkEndsAt) : "Everything shared has ended";
              return (
                <div key={key} data-exit-row={key}>
                  <TableRow columns={COLUMNS} phoneColumns={PHONE_COLUMNS} selected={expanded} className={`py-2.5 ${TABLET_GRID}`}>
                    <TableCell>
                      <PersonCell name="" email={inv.email} wrap extra={`Invited ${formatDate(inv.createdAt)} · ${shareCount}`} tabletExtra={`Invited · ${shareCount}`} />
                    </TableCell>
                    <TableCell hideOnPhone>
                      <span className="flex flex-col items-start gap-0.5">
                        <Badge tone="warn">Invited</Badge>
                        <span className="text-caption text-muted" title={`Invited ${formatDateTime(inv.createdAt)}`}>
                          {life}
                        </span>
                      </span>
                    </TableCell>
                    <TableCell hideOnPhone muted className={TABLET_HIDE}>
                      {live.length}
                    </TableCell>
                    <TableCell hideOnPhone muted>
                      —
                    </TableCell>
                    <TableCell hideOnPhone muted className={TABLET_HIDE}>
                      —
                    </TableCell>
                    <TableCell align="end">
                      <Button size="sm" iconEnd={expanded ? "chev-d" : "chev-r"} aria-expanded={expanded} aria-controls={`invite-${i}`} aria-label={`Manage the invite for ${inv.email}`} onClick={() => toggle(key)}>
                        Manage
                      </Button>
                    </TableCell>
                  </TableRow>
                  {expanded && (
                    <div role="row" id={`invite-${i}`} className="border-t border-line bg-paper px-4 py-4 motion-safe:animate-rise-in max-sm:px-3">
                      <div role="cell" className="flex flex-col gap-5">
                        <section aria-label={`What ${inv.email} gets`}>
                          <p className="mb-2 text-label tracking-[0.06em] text-muted uppercase">What they get when they accept</p>
                          {inv.access.length ? <AccessTree items={inv.access} onChange={() => void load()} who={inv.email} invite /> : <p className="text-small text-muted">Nothing shared with them right now.</p>}
                          <p className="mt-3 text-small text-muted">{life}.</p>
                        </section>

                        {resent[inv.email] && (
                          <Banner tone={resent[inv.email].emailed ? "ok" : "info"} title={inviteLinkTitle(resent[inv.email])}>
                            <span className="mb-2 block">{inviteLinkText(resent[inv.email])}</span>
                            <CopyLink url={resent[inv.email].url} label="Invite link" title={`Invite for ${inv.email}`} />
                          </Banner>
                        )}

                        <GiveAccess email={inv.email} who={inv.email} access={inv.access} onDone={() => void load()} />

                        {cancelling === inv.email ? (
                          <InlinePanel
                            tone="bad"
                            title={`Cancel the invite for ${inv.email}?`}
                            description="Their invite links stop working and nothing stays shared with them."
                            footer={
                              <>
                                <Button type="button" onClick={() => setCancelling(null)}>
                                  Keep the invite
                                </Button>
                                <Button type="button" variant="danger" icon="trash" loading={busy === "cancel" + inv.email} onClick={() => cancelInvite(inv)}>
                                  {busy === "cancel" + inv.email ? "Cancelling" : "Cancel invite"}
                                </Button>
                              </>
                            }
                          />
                        ) : (
                          <div className="flex flex-wrap items-center gap-2 max-sm:flex-col max-sm:items-stretch">
                            {newest ? (
                              <>
                                <Button type="button" size="sm" icon="copy" loading={busy === "copy" + inv.email} onClick={() => inviteLink(inv, newest.id, false)}>
                                  Copy invite link
                                </Button>
                                {inv.byEmail && (
                                  <Button type="button" size="sm" icon="send" loading={busy === "resend" + inv.email} onClick={() => inviteLink(inv, newest.id, true)}>
                                    Resend invite
                                  </Button>
                                )}
                              </>
                            ) : (
                              <p className="text-small text-muted">Extend something above to send the invite again.</p>
                            )}
                            <Button type="button" size="sm" variant="ghost" icon="trash" className="sm:ml-auto" onClick={() => setCancelling(inv.email)}>
                              Cancel invite…
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </Table>
        </div>
      )}

      {nobody && (
        <EmptyState
          className="mt-4"
          size="compact"
          pose="hello"
          drawKey="people"
          title="Just you so far"
          description="Invite someone and they'll only see the folder or file you pick."
        />
      )}

      <p className="mt-4 text-small text-muted">Removing a guest ends their shares and signs them out. Files they added stay in your storage.</p>

      <GroupsSection version={data?.people.length ?? 0} onChange={() => void load()} />
    </div>
  );
}
