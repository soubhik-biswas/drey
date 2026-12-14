"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api, errorText } from "@/client/api";
import { formatDate, formatDateTime, formatEnds, plural, ROLE_LABEL } from "@/client/format";
import { ShareDialog, type Share } from "@/components/ShareDialog";
import { CopyLink } from "@/components/sharing/CopyLink";
import { inviteLife, inviteLinkText, inviteLinkTitle, type InviteLinkResult } from "@/components/sharing/text";
import {
  Avatar,
  Badge,
  Banner,
  Button,
  EmptyState,
  Fab,
  Field,
  Icon,
  InlinePanel,
  PageHeader,
  Select,
  SkeletonRows,
  Table,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
  useWideScreen,
} from "@/components/ui";
import { PathText } from "@/components/admin/PathText";
import { exitRows, seenLabel } from "@/components/admin/rows";
import { GroupsSection } from "@/components/admin/GroupsSection";
import { FolderChoice } from "@/components/sharing/FolderChoice";
import { folderName } from "@/components/sharing/folder-choice";

type Person = { id: number; email: string; name: string; createdAt: number; lastSeenAt: number | null; signIn: string; status: string; shares: Share[] };
type Data = { owner: { name: string; email: string; lastSeenAt: number | null; signIn: string }; people: Person[]; pending: Share[]; links: Share[] };

const COLUMNS = "minmax(0,1fr) 150px 90px 160px 130px 112px";
const TABLET_COLUMNS = "minmax(0,1fr) 110px 130px 112px";
const PHONE_COLUMNS = "minmax(0,1fr) auto";
const TABLET_GRID = "md:max-xl:grid-cols-(--cols-md)";
const TABLET_HIDE = "md:max-xl:hidden";

function InviteGuest({ onDone }: { onDone: () => void }) {
  const [buckets, setBuckets] = useState<{ id: number; name: string }[] | null>(null);
  const [listError, setListError] = useState("");
  const [bucket, setBucket] = useState<number | null>(null);
  const [choice, setChoice] = useState<string | null>("");
  const [target, setTarget] = useState<string | null>(null);
  const loadBuckets = () => {
    setListError("");
    api<{ buckets: { id: number; name: string }[] }>("/buckets").then(
      (r) => (setBuckets(r.buckets), setBucket((b) => b ?? r.buckets[0]?.id ?? null)),
      (e) => setListError(errorText(e)),
    );
  };
  useEffect(() => {
    loadBuckets();
  }, []);
  const storageName = buckets?.find((b) => b.id === bucket)?.name ?? "";
  if (target !== null && bucket) return <ShareDialog bucketId={bucket} target={target} targetName={folderName(target, storageName)} onClose={onDone} />;
  const none = buckets !== null && buckets.length === 0;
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
          <Field
            label="Storage"
            error={listError ? `Couldn't load your storage. ${listError}` : undefined}
            fix={
              listError && (
                <Button type="button" size="sm" variant="ghost" icon="refresh" onClick={loadBuckets}>
                  Try again
                </Button>
              )
            }
            hint={
              none ? (
                <>
                  Nothing connected yet. <Link href="/settings/storage/connect">Add storage</Link> first.
                </>
              ) : undefined
            }
          >
            <Select block value={bucket ?? ""} disabled={!buckets?.length} onChange={(e) => (setBucket(Number(e.target.value)), setChoice(""))}>
              {buckets === null && <option value="">{listError ? "Not loaded" : "Loading storage…"}</option>}
              {none && <option value="">No storage yet</option>}
              {buckets?.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
          <FolderChoice key={bucket ?? 0} bucketId={bucket} storageName={storageName} value={choice} onChange={setChoice} />
        </div>
      </InlinePanel>
    </form>
  );
}

function OwnerBadge() {
  return <span className="inline-flex h-[22px] items-center rounded-full bg-ink px-2 text-caption font-semibold text-paper">Owner</span>;
}

function PersonCell({ name, email, extra, tabletExtra }: { name: string; email: string; extra?: React.ReactNode; tabletExtra?: React.ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <Avatar name={name || email} seed={email} size="md" decorative />
      <span className="flex min-w-0 flex-col">
        <span className="font-semibold text-ink ellipsis">{name || email}</span>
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
  const [resent, setResent] = useState<Record<number, InviteLinkResult>>({});
  const [confirm, setConfirm] = useState<number | null>(null);
  const [open, setOpen] = useState<number | null>(null);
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

  const total = data ? 1 + data.people.length : 0;
  const nobody = data && !data.people.length && !data.pending.length;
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
            ["Waiting to accept", data.pending.length],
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

      {!data && !error && <SkeletonRows rows={4} label="Loading people" />}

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
              const expanded = open === p.id;
              const seen = p.lastSeenAt ? seenLabel(p.lastSeenAt) : "Never";
              const status = p.status === "active" ? "Guest" : "No active shares";
              const shareCount = `${p.shares.length} ${p.shares.length === 1 ? "share" : "shares"}`;
              return (
                <div key={p.id} data-exit-row={"u" + p.id}>
                  <TableRow columns={COLUMNS} phoneColumns={PHONE_COLUMNS} selected={expanded} className={`py-2.5 ${TABLET_GRID}`}>
                    <TableCell>
                      <PersonCell name={p.name} email={p.email} extra={`${status} · ${shareCount} · Seen ${seen.toLowerCase()}`} tabletExtra={`${shareCount} · ${p.signIn}`} />
                    </TableCell>
                    <TableCell hideOnPhone>{p.status === "active" ? <span className="text-ink">Guest</span> : <span className="text-muted">No active shares</span>}</TableCell>
                    <TableCell hideOnPhone muted className={TABLET_HIDE}>
                      {p.shares.length}
                    </TableCell>
                    <TableCell hideOnPhone muted>
                      <span title={p.lastSeenAt ? formatDateTime(p.lastSeenAt) : undefined}>{seen}</span>
                    </TableCell>
                    <TableCell hideOnPhone muted className={`ellipsis ${TABLET_HIDE}`}>
                      {p.signIn}
                    </TableCell>
                    <TableCell align="end">
                      <Button size="sm" iconEnd={expanded ? "chev-d" : "chev-r"} aria-expanded={expanded} aria-controls={`person-${p.id}`} onClick={() => (setOpen(expanded ? null : p.id), setConfirm(null))}>
                        Manage
                      </Button>
                    </TableCell>
                  </TableRow>
                  {expanded && (
                    <div role="row" id={`person-${p.id}`} className="border-t border-line bg-paper px-4 py-4 motion-safe:animate-rise-in">
                      <div role="cell" className="flex flex-col gap-4">
                        <div>
                          <p className="mb-2 text-label tracking-[0.06em] text-muted uppercase">What {p.name || "they"} can open</p>
                          {p.shares.length ? (
                            <ul className="flex flex-col gap-1.5">
                              {p.shares.map((s) => (
                                <li key={s.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small">
                                  <Icon name={s.targetType === "file" ? "file" : "folder"} size={16} className="text-muted" />
                                  <PathText path={`${s.bucketName}/${s.target}`} className="min-w-0 text-ink" />
                                  <Badge tone="link">{ROLE_LABEL[s.role] ?? s.role}</Badge>
                                  <span className="text-muted">{formatEnds(s.endsAt)}</span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-small text-muted">Nothing shared with them right now.</p>
                          )}
                        </div>

                        {reset?.id === p.id && (
                          <Banner tone={reset.emailed ? "ok" : "info"} title={reset.emailed ? "Reset link emailed" : "Email isn't set up"}>
                            <p className="mb-2 text-small">It works for 7 days. {reset.emailed ? "You can also send it yourself:" : "Send this link to them yourself:"}</p>
                            <CopyLink url={reset.url} label="Reset link" title="Reset your password" />
                          </Banner>
                        )}

                        {confirm === p.id ? (
                          <InlinePanel
                            tone="bad"
                            title={`Remove ${p.name || p.email}?`}
                            description={`${p.shares.length ? `Their ${p.shares.length} ${p.shares.length === 1 ? "share ends" : "shares end"} and they` : "They"}'re signed out straight away. Files they added stay in your storage.`}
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
                            {!p.shares.length && (
                              <Button size="sm" icon="share" href="/library">
                                Share something
                              </Button>
                            )}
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

            {data.pending.map((s) => (
              <div key={"p" + s.id} data-exit-row={"p" + s.id}>
                <TableRow columns={COLUMNS} phoneColumns={PHONE_COLUMNS} className={`py-2.5 ${TABLET_GRID}`}>
                  <TableCell>
                    <PersonCell
                      name=""
                      email={s.person?.email ?? ""}
                      extra={
                        <>
                          Invited {formatDate(s.createdAt)} · <PathText path={`${s.bucketName}/${s.target}`} />
                        </>
                      }
                    />
                    <span className="mt-1 hidden pl-11 text-caption text-muted md:block">
                      <PathText path={`${s.bucketName}/${s.target}`} />
                    </span>
                  </TableCell>
                  <TableCell hideOnPhone>
                    <span className="flex flex-col items-start gap-0.5">
                      <Badge tone="warn">Invited</Badge>
                      <span className="text-caption text-muted" title={`Invited ${formatDateTime(s.createdAt)}`}>
                        {inviteLife(s)}
                      </span>
                    </span>
                  </TableCell>
                  <TableCell hideOnPhone muted className={TABLET_HIDE}>
                    1
                  </TableCell>
                  <TableCell hideOnPhone muted>
                    —
                  </TableCell>
                  <TableCell hideOnPhone muted className={TABLET_HIDE}>
                    —
                  </TableCell>
                  <TableCell align="end">
                    <span className="flex flex-wrap justify-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        icon="copy"
                        aria-label={`Copy invite link for ${s.person?.email ?? "this invite"}`}
                        loading={busy === "copy" + s.id}
                        onClick={() =>
                          act("copy" + s.id, async () => {
                            const r = await api<{ url: string; endsAt: number | null }>(`/shares/${s.id}/invite-link`, { body: {} });
                            setResent((prev) => ({ ...prev, [s.id]: { url: r.url, endsAt: r.endsAt, emailed: false, replaced: false } }));
                            void load();
                          })
                        }
                      >
                        Copy link
                      </Button>
                      {s.invite?.byEmail && (
                        <Button
                          type="button"
                          size="sm"
                          icon="send"
                          aria-label={`Resend the invite to ${s.person?.email ?? "this person"}`}
                          loading={busy === "resend" + s.id}
                          onClick={() =>
                            act("resend" + s.id, async () => {
                              const r = await api<{ emailed: boolean; url: string; endsAt: number | null }>(`/shares/${s.id}/resend`, { body: {} });
                              setResent((prev) => ({ ...prev, [s.id]: { url: r.url, endsAt: r.endsAt, emailed: r.emailed, replaced: true } }));
                              void load();
                            })
                          }
                        >
                          Resend
                        </Button>
                      )}
                    </span>
                  </TableCell>
                </TableRow>
                {resent[s.id] && (
                  <div role="row" className="border-t border-line bg-paper px-4 py-3 motion-safe:animate-rise-in">
                    <div role="cell">
                      <Banner tone={resent[s.id].emailed ? "ok" : "info"} title={inviteLinkTitle(resent[s.id])}>
                        <span className="mb-2 block">{inviteLinkText(resent[s.id])}</span>
                        <CopyLink url={resent[s.id].url} label="Invite link" title={s.targetName} />
                      </Banner>
                    </div>
                  </div>
                )}
              </div>
            ))}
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

      <GroupsSection version={data?.people.length ?? 0} />
    </div>
  );
}
