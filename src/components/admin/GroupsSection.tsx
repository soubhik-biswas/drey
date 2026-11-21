"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatEnds, ROLE_LABEL, ROLE_TEXT } from "@/client/format";
import type { Share } from "@/components/ShareDialog";
import {
  AvatarStack,
  Banner,
  Button,
  Card,
  Checkbox,
  EmptyState,
  Field,
  Icon,
  IconButton,
  InlinePanel,
  Input,
  Menu,
  Select,
  SkeletonRows,
  toast,
} from "@/components/ui";

type Guest = { id: number; name: string; email: string };
type Group = { id: number; name: string; createdAt: number; members: Guest[]; shares: Share[] };
type Data = { groups: Group[]; guests: Guest[]; mail: boolean };

const DAY = 86400_000;
const LENGTHS: [string, string][] = [
  ["7", "1 week"],
  ["30", "30 days"],
  ["90", "3 months"],
  ["365", "1 year"],
];

function MemberPicker({ guests, value, onChange }: { guests: Guest[]; value: number[]; onChange: (v: number[]) => void }) {
  if (!guests.length)
    return <p className="text-small text-muted">Groups are made of guests. Invite someone first, then add them here.</p>;
  return (
    <fieldset className="flex max-h-72 flex-col gap-2.5 overflow-y-auto pr-1">
      <legend className="mb-2 text-small font-semibold text-ink">People in the group</legend>
      {guests.map((g) => (
        <Checkbox
          key={g.id}
          checked={value.includes(g.id)}
          onCheckedChange={(on) => onChange(on ? [...value, g.id] : value.filter((x) => x !== g.id))}
          label={g.name || g.email}
          description={g.name ? g.email : undefined}
        />
      ))}
    </fieldset>
  );
}

function NewGroup({ guests, onDone, onCancel }: { guests: Guest[]; onDone: (g: Group) => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [members, setMembers] = useState<number[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="mb-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          onDone((await api<{ group: Group }>("/groups", { body: { name, members } })).group);
        } catch (err) {
          setError(errorText(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <InlinePanel
        title="New group"
        description="Share with the group once and everyone in it can open it. People you add later get access too."
        icon="group"
        onClose={onCancel}
        footer={
          <>
            <Button type="button" onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit" icon="plus" loading={busy}>
              {busy ? "Making group" : "Make group"}
            </Button>
          </>
        }
      >
        <div className="grid gap-5 md:grid-cols-[minmax(0,260px)_minmax(0,1fr)]">
          <Field label="Name" error={error || undefined}>
            <Input autoFocus required maxLength={60} value={name} placeholder="Family" onChange={(e) => (setName(e.target.value), setError(""))} />
          </Field>
          <MemberPicker guests={guests} value={members} onChange={setMembers} />
        </div>
      </InlinePanel>
    </form>
  );
}

function ShareWithGroup({ group, mail, onDone, onCancel }: { group: Group; mail: boolean; onDone: () => void; onCancel: () => void }) {
  const [buckets, setBuckets] = useState<{ id: number; name: string }[] | null>(null);
  const [bucket, setBucket] = useState<number | null>(null);
  const [path, setPath] = useState("");
  const [role, setRole] = useState("viewer");
  const [days, setDays] = useState("30");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [endsAt, setEndsAt] = useState(0);
  const loadBuckets = () => {
    setLoadError("");
    api<{ buckets: { id: number; name: string }[] }>("/buckets").then(
      (r) => (setBuckets(r.buckets), setBucket(r.buckets[0]?.id ?? null)),
      (e) => setLoadError(errorText(e)),
    );
  };
  useEffect(() => {
    loadBuckets();
  }, []);
  useEffect(() => setEndsAt(Date.now() + Number(days) * DAY), [days]);

  const target = () => {
    const p = path.trim().replace(/^\/+/, "");
    return p && !p.endsWith("/") && !/\.[a-z0-9]{1,5}$/i.test(p) ? p + "/" : p;
  };

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!bucket) return;
        setBusy(true);
        setError("");
        try {
          const r = await api<{ emailed: number }>(`/groups/${group.id}/shares`, { body: { bucket, target: target(), role, endsAt: Date.now() + Number(days) * DAY } });
          toast.ok(`Shared with ${group.name}`, { description: r.emailed ? `Emailed ${r.emailed} ${r.emailed === 1 ? "person" : "people"}.` : undefined });
          onDone();
        } catch (err) {
          setError(errorText(err));
        } finally {
          setBusy(false);
        }
      }}
      className="mt-4 flex flex-col gap-4 border-t border-line pt-4 motion-safe:animate-rise-in"
    >
      <p className="font-semibold text-ink">Share with {group.name}</p>
      {loadError && (
        <Banner
          tone="bad"
          action={
            <Button type="button" size="sm" icon="refresh" onClick={loadBuckets}>
              Try again
            </Button>
          }
        >
          {loadError}
        </Banner>
      )}
      {buckets && !buckets.length ? (
        <p className="text-small text-muted">Connect storage first, then share a folder from it.</p>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-[minmax(0,180px)_minmax(0,1fr)]">
            <Field label="Storage">
              <Select block value={bucket ?? ""} onChange={(e) => setBucket(Number(e.target.value))} disabled={!buckets}>
                {(buckets ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Folder or file" hint="Leave it empty to share everything in this storage." optional error={error || undefined}>
              <Input icon="folder" inputClassName="font-mono" value={path} placeholder="Photos/Wedding 2026/" onChange={(e) => (setPath(e.target.value), setError(""))} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Role" hint={ROLE_TEXT[role]}>
              <Select block value={role} onChange={(e) => setRole(e.target.value)}>
                {["viewer", "uploader", "editor"].map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="For" hint={endsAt ? formatEnds(endsAt) : undefined}>
              <Select block value={days} onChange={(e) => setDays(e.target.value)}>
                {LENGTHS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <p className="text-small text-muted">
            {group.members.length
              ? `${group.members.length} ${group.members.length === 1 ? "person gets" : "people get"} access${mail ? " and an email" : ""}.`
              : "Nobody is in this group yet. People you add later get access."}
          </p>
        </>
      )}
      <div className="flex flex-wrap justify-end gap-2 max-sm:flex-col-reverse max-sm:items-stretch">
        <Button type="button" onClick={onCancel}>
          Cancel
        </Button>
        {(!buckets || buckets.length > 0) && (
          <Button type="submit" icon="share" loading={busy} disabled={!bucket}>
            {busy ? "Sharing" : "Share"}
          </Button>
        )}
      </div>
    </form>
  );
}

function GroupCard({ group, data, onChange }: { group: Group; data: Data; onChange: () => void }) {
  const [mode, setMode] = useState<"view" | "rename" | "members" | "share" | "delete">("view");
  const [name, setName] = useState(group.name);
  const [members, setMembers] = useState(group.members.map((m) => m.id));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (id: string, fn: () => Promise<void>) => {
    setBusy(id);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  const patch = (body: Record<string, unknown>, done: string) =>
    run("save", async () => {
      await api(`/groups/${group.id}`, { method: "PATCH", body });
      toast.ok(done);
      setMode("view");
      onChange();
    });

  return (
    <Card as="article" className="flex flex-col">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-h3 text-ink ellipsis">{group.name}</h3>
        </div>
        <Menu
          trigger={<IconButton icon="more" label={`More options for ${group.name}`} dense />}
          align="end"
          items={[
            { label: "Share something", icon: "share", onSelect: () => setMode("share") },
            { label: "Edit people", icon: "user-plus", onSelect: () => (setMembers(group.members.map((m) => m.id)), setMode("members")) },
            { label: "Rename", icon: "rename", onSelect: () => (setName(group.name), setMode("rename")) },
            "separator",
            { label: "Delete group", icon: "trash", danger: true, onSelect: () => setMode("delete") },
          ]}
        />
      </div>
      {group.members.length ? (
        <div className="mt-3 flex items-center gap-3">
          <AvatarStack people={group.members.map((m) => ({ name: m.name || m.email, seed: m.email }))} max={5} size="sm" />
          <p className="min-w-0 text-small text-muted ellipsis" title={group.members.map((m) => m.name || m.email).join(", ")}>
            {group.members.map((m) => (m.name || m.email).split(" ")[0]).join(", ")}
          </p>
        </div>
      ) : null}
      <p className="mt-2 text-small text-muted">
        {group.members.length} {group.members.length === 1 ? "person" : "people"} · shares with this group reach everyone in it
      </p>

      {group.shares.length > 0 && (
        <ul className="mt-3 flex flex-col">
          {group.shares.map((s) => (
            <li key={s.id} className="flex items-center gap-3 border-t border-line py-2.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-sm bg-selected text-link">
                <Icon name={s.targetType === "file" ? "file" : "folder"} size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-ink ellipsis" title={`${s.bucketName}/${s.target}`}>
                  {s.targetName}
                </span>
                <span className="block text-caption font-normal text-muted">
                  {ROLE_LABEL[s.role] ?? s.role} · {formatEnds(s.endsAt)}
                </span>
              </span>
              <IconButton
                icon="link-off"
                label={`Stop sharing ${s.targetName} with ${group.name}`}
                dense
                loading={busy === "stop" + s.id}
                onClick={() =>
                  void run("stop" + s.id, async () => {
                    await api(`/shares/${s.id}`, { method: "DELETE", body: {} });
                    toast.ok(`Stopped sharing ${s.targetName}`);
                    onChange();
                  })
                }
              />
            </li>
          ))}
        </ul>
      )}

      {error && mode === "view" && <Banner tone="bad" className="mt-3">{error}</Banner>}

      {mode === "view" && (
        <div className="mt-auto flex flex-wrap gap-2 pt-4">
          <Button size="sm" icon="share" onClick={() => setMode("share")}>
            Share something
          </Button>
          <Button size="sm" variant="ghost" icon="user-plus" onClick={() => (setMembers(group.members.map((m) => m.id)), setMode("members"))}>
            Edit people
          </Button>
        </div>
      )}

      {mode === "share" && <ShareWithGroup group={group} mail={data.mail} onCancel={() => setMode("view")} onDone={() => (setMode("view"), onChange())} />}

      {mode === "rename" && (
        <form className="mt-4 flex flex-col gap-3 border-t border-line pt-4 motion-safe:animate-rise-in" onSubmit={(e) => (e.preventDefault(), void patch({ name }, "Group renamed"))}>
          <Field label="Group name" error={error || undefined}>
            <Input autoFocus required maxLength={60} value={name} onChange={(e) => (setName(e.target.value), setError(""))} />
          </Field>
          <div className="flex justify-end gap-2 max-sm:flex-col-reverse max-sm:items-stretch">
            <Button type="button" onClick={() => setMode("view")}>
              Cancel
            </Button>
            <Button type="submit" icon="check" loading={busy === "save"}>
              Rename
            </Button>
          </div>
        </form>
      )}

      {mode === "members" && (
        <form className="mt-4 flex flex-col gap-3 border-t border-line pt-4 motion-safe:animate-rise-in" onSubmit={(e) => (e.preventDefault(), void patch({ members }, "People updated"))}>
          <MemberPicker guests={data.guests} value={members} onChange={setMembers} />
          {error && <Banner tone="bad">{error}</Banner>}
          <p className="text-small text-muted">People you take out lose what the group shares straight away. Their own shares stay.</p>
          <div className="flex justify-end gap-2 max-sm:flex-col-reverse max-sm:items-stretch">
            <Button type="button" onClick={() => setMode("view")}>
              Cancel
            </Button>
            <Button type="submit" icon="check" loading={busy === "save"} disabled={!data.guests.length}>
              Save people
            </Button>
          </div>
        </form>
      )}

      {mode === "delete" && (
        <InlinePanel
          tone="bad"
          className="mt-4"
          title={`Delete ${group.name}?`}
          description={
            group.shares.length
              ? `Its ${group.shares.length} ${group.shares.length === 1 ? "share stops" : "shares stop"} and everyone in it loses that access. Their own shares stay.`
              : "Nobody loses access to anything. Their own shares stay."
          }
          footer={
            <>
              <Button type="button" onClick={() => setMode("view")}>
                Keep it
              </Button>
              <Button
                type="button"
                variant="danger"
                icon="trash"
                loading={busy === "delete"}
                onClick={() =>
                  void run("delete", async () => {
                    await api(`/groups/${group.id}`, { method: "DELETE", body: {} });
                    toast.ok(`Deleted ${group.name}`);
                    onChange();
                  })
                }
              >
                {busy === "delete" ? "Deleting" : "Delete group"}
              </Button>
            </>
          }
        >
          {error && <Banner tone="bad">{error}</Banner>}
        </InlinePanel>
      )}
    </Card>
  );
}

export function GroupsSection({ version }: { version: number }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const load = () =>
    api<Data>("/groups").then(
      (d) => (setData(d), setError("")),
      (e) => setError(errorText(e)),
    );
  useEffect(() => {
    void load();
  }, [version]);
  useEffect(() => {
    if (data && location.hash === "#groups") document.getElementById("groups")?.scrollIntoView({ block: "start" });
  }, [!!data]);

  return (
    <section aria-labelledby="groups" className="mt-10">
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="groups" className="scroll-mt-24 text-h2 text-ink">
            Groups
          </h2>
          <p className="text-body text-muted">Share once with people you often share with together.</p>
        </div>
        {!creating && data && data.groups.length > 0 && (
          <Button icon="plus" onClick={() => setCreating(true)}>
            New group
          </Button>
        )}
      </div>

      {error && (
        <Banner
          tone="bad"
          className="mb-4"
          action={
            <Button size="sm" icon="refresh" onClick={() => void load()}>
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}

      {creating && data && (
        <NewGroup
          guests={data.guests}
          onCancel={() => setCreating(false)}
          onDone={(g) => {
            setCreating(false);
            toast.ok(`Made ${g.name}`);
            void load();
          }}
        />
      )}

      {!data && !error && <SkeletonRows rows={2} label="Loading groups" />}

      {data && data.groups.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {data.groups.map((g) => (
            <GroupCard key={g.id + ":" + g.members.length + ":" + g.shares.length + ":" + g.name} group={g} data={data} onChange={() => void load()} />
          ))}
        </div>
      )}

      {data && !data.groups.length && !creating && (
        <EmptyState
          size="compact"
          pose="thinking"
          drawKey="groups"
          title="Groups stay out of the way"
          description="Make one when you keep sharing with the same people."
          actions={
            <Button size="sm" icon="plus" onClick={() => setCreating(true)}>
              New group
            </Button>
          }
        />
      )}
    </section>
  );
}
