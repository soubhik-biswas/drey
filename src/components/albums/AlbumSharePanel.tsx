"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatDateTime, formatEnds, formatRelative, fromDateInput, toDateInput } from "@/client/format";
import { Avatar, Badge, Banner, Button, Chip, ConfirmDialog, Field, Icon, IconButton, InlinePanel, Input, Select, SectionTitle, Switch, toast } from "@/components/ui";
import { CopyLink } from "@/components/sharing/CopyLink";
import type { Adding, AlbumLink, AlbumPerson } from "./types";

const DAY = 86400_000;
const PRESETS = [1, 7, 30, 90];
const folderText = (f: NonNullable<Adding["folder"]>) => `${f.bucketName} › ${f.prefix.replace(/\/$/, "")}`;

function stateBadge(l: AlbumLink) {
  if (l.state === "paused") return <Badge tone="warn" icon="pause">Paused</Badge>;
  if (l.state === "ended") return <Badge tone="bad">Ended</Badge>;
  return <Badge tone="ok">Open</Badge>;
}

function LinkRow({ albumId, link, onChange }: { albumId: number; link: AlbumLink; onChange: () => Promise<void> }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [stopping, setStopping] = useState(false);
  const opened = link.opens ? `Opened ${link.opens === 1 ? "once" : `${link.opens.toLocaleString("en-GB")} times`}` : "Not opened yet";
  const last = link.lastUsedAt ? `, last ${formatRelative(link.lastUsedAt)}` : "";

  async function patch(what: string, body: Record<string, unknown>, done: string) {
    setBusy(what);
    setError("");
    try {
      await api(`/albums/${albumId}/links/${link.id}`, { method: "PATCH", body });
      await onChange();
      toast.ok(done);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  }

  return (
    <li className="rounded-lg border border-line bg-paper p-3.5">
      <div className="flex flex-wrap items-center gap-2">
        {stateBadge(link)}
        {link.hasPassword && <Badge icon="key-lock">Password</Badge>}
        <Badge icon={link.allowDownload ? "download" : "eye"}>{link.allowDownload ? "Downloads allowed" : "View only"}</Badge>
        {link.allowAdd && (
          <Badge tone="link" icon="upload">
            People can add photos
          </Badge>
        )}
      </div>
      <div className="mt-3">
        <CopyLink url={link.url} label="Album link" />
      </div>
      <p className="mt-2.5 text-small text-muted">
        <span className="text-ink">{formatEnds(link.endsAt)}.</span>{" "}
        <span title={link.lastUsedAt ? formatDateTime(link.lastUsedAt) : undefined}>
          {opened}
          {last}.
        </span>
      </p>
      {link.state === "paused" && <p className="mt-1 text-small text-muted">While paused, people with the link see a short note instead of the photos.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          size="sm"
          icon={link.paused ? "play" : "pause"}
          loading={busy === "pause"}
          onClick={() => patch("pause", { paused: !link.paused }, link.paused ? "Link opened again" : "Link paused")}
        >
          {link.paused ? "Resume" : "Pause"}
        </Button>
        <Button
          size="sm"
          icon="clock-end"
          loading={busy === "extend"}
          onClick={() => patch("extend", { endsAt: Math.max(link.endsAt, Date.now()) + 30 * DAY }, "Link extended by 30 days")}
        >
          Add 30 days
        </Button>
        <Button
          size="sm"
          icon={link.allowDownload ? "eye" : "download"}
          loading={busy === "download"}
          onClick={() => patch("download", { allowDownload: !link.allowDownload }, link.allowDownload ? "Downloads turned off" : "Downloads turned on")}
        >
          {link.allowDownload ? "Make view only" : "Allow downloads"}
        </Button>
        <Button
          size="sm"
          icon={link.allowAdd ? "close" : "upload"}
          loading={busy === "add"}
          onClick={() => patch("add", { allowAdd: !link.allowAdd }, link.allowAdd ? "People can’t add photos with this link now" : "People can add photos with this link")}
        >
          {link.allowAdd ? "Stop adding" : "Let people add"}
        </Button>
        {link.hasPassword && (
          <Button size="sm" icon="unlock" loading={busy === "password"} onClick={() => patch("password", { password: null }, "Password removed")}>
            Remove password
          </Button>
        )}
        <Button size="sm" variant="ghost" icon="link-off" className="text-bad" onClick={() => setStopping(true)}>
          Stop link
        </Button>
      </div>
      {error && (
        <Banner tone="bad" title="That didn’t work" className="mt-3" onDismiss={() => setError("")}>
          {error}
        </Banner>
      )}
      <ConfirmDialog
        open={stopping}
        onOpenChange={setStopping}
        tone="danger"
        title="Stop this link?"
        description="Anyone who has it sees that sharing stopped. The photos stay in the album and in their folders."
        confirmLabel="Stop link"
        onConfirm={async () => {
          await api(`/albums/${albumId}/links/${link.id}`, { method: "DELETE" });
          await onChange();
          toast.ok("Link stopped");
        }}
      />
    </li>
  );
}

type Bucket = { id: number; name: string };

function FolderSetting({ albumId, albumName, adding, onChange }: { albumId: number; albumName: string; adding: Adding; onChange: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [buckets, setBuckets] = useState<Bucket[]>([]);
  const [bucket, setBucket] = useState("");
  const [folder, setFolder] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!editing) return;
    api<{ buckets: Bucket[] }>("/buckets").then(
      (r) => {
        setBuckets(r.buckets);
        setBucket((b) => b || String(r.buckets[0]?.id ?? ""));
      },
      (e) => setError(errorText(e)),
    );
  }, [editing]);

  const open = () => {
    setEditing(true);
    setError("");
    setBucket(adding.folder ? String(adding.folder.bucketId) : "");
    setFolder(adding.folder?.prefix.replace(/\/$/, "") ?? `Albums/${albumName}`);
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/albums/${albumId}/adding`, { method: "PATCH", body: { bucket: Number(bucket), folder } });
      await onChange();
      setEditing(false);
      toast.ok("New photos will go there");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function turnOn() {
    setBusy(true);
    setError("");
    try {
      await api(`/albums/${albumId}/adding`, { method: "PATCH", body: { off: false } });
      await onChange();
      toast.ok("Adding turned on");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 rounded-lg border border-line bg-paper p-3.5">
      {!editing ? (
        <div className="flex flex-wrap items-center gap-3">
          <Icon name="folder" size={18} className="text-muted" />
          <p className="min-w-0 flex-1 basis-60 text-small text-muted">
            {adding.folder ? (
              <>
                Photos people add go to <span className="font-mono break-all text-ink">{folderText(adding.folder)}</span>. They stay there even if you remove them from the album.
              </>
            ) : (
              <>
                Photos people add go to a folder you pick. Until you do, it’s <span className="font-mono break-all text-ink">Albums/{albumName}</span> in your first storage.
              </>
            )}
          </p>
          <Button size="sm" icon="folder-open" onClick={open}>
            {adding.folder ? "Change folder" : "Pick a folder"}
          </Button>
        </div>
      ) : (
        <form onSubmit={save} className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,180px)_minmax(0,1fr)]">
            {buckets.length > 1 && (
              <Field label="Storage">
                <Select block value={bucket} onChange={(e) => setBucket(e.target.value)}>
                  {buckets.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Folder" hint="A folder path, like Family/Wedding. It’s made when the first photo arrives." className={buckets.length > 1 ? undefined : "sm:col-span-2"}>
              <Input icon="folder" value={folder} onChange={(e) => setFolder(e.target.value)} required inputClassName="font-mono" spellCheck={false} autoCapitalize="off" />
            </Field>
          </div>
          <div className="flex justify-end gap-2 max-sm:flex-col-reverse max-sm:items-stretch">
            <Button type="button" size="sm" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" icon="check" loading={busy} disabled={!bucket}>
              Use this folder
            </Button>
          </div>
        </form>
      )}
      {adding.off && (
        <Banner
          tone="warn"
          title="Adding is turned off"
          className="mt-3"
          action={
            <Button size="sm" icon="upload" loading={busy} onClick={() => void turnOn()}>
              Turn adding on
            </Button>
          }
        >
          No one can add photos until you turn it back on. What they already added stays.
        </Banner>
      )}
      {error && (
        <Banner tone="bad" title="That didn’t work" className="mt-3" onDismiss={() => setError("")}>
          {error}
        </Banner>
      )}
    </div>
  );
}

type Guest = { id: number; name: string; email: string };

function PeopleSection({ albumId, people, onChange }: { albumId: number; people: AlbumPerson[]; onChange: () => Promise<void> }) {
  const [email, setEmail] = useState("");
  const [canAdd, setCanAdd] = useState(false);
  const [busy, setBusy] = useState<number | "add" | null>(null);
  const [error, setError] = useState("");
  const [guests, setGuests] = useState<Guest[]>([]);
  const [invite, setInvite] = useState<{ email: string; url: string } | null>(null);
  const [removing, setRemoving] = useState<AlbumPerson | null>(null);

  useEffect(() => {
    api<{ people: Guest[] }>("/people").then(
      (r) => setGuests(r.people),
      () => {},
    );
  }, []);

  const suggestions = guests.filter((g) => !people.some((p) => p.email === g.email));

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy("add");
    setError("");
    setInvite(null);
    try {
      const r = await api<{ person: AlbumPerson; url: string; emailed: boolean }>(`/albums/${albumId}/people`, { body: { email, canAdd } });
      await onChange();
      setEmail("");
      setCanAdd(false);
      const who = r.person.name ?? r.person.email ?? "them";
      if (r.emailed) toast.ok(`Shared with ${who}`, { description: "They got an email with a link." });
      else if (r.person.pending) setInvite({ email: r.person.email ?? "", url: r.url });
      else toast.ok(`Shared with ${who}`, { description: "It’s in their Albums when they sign in." });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  async function setAdd(p: AlbumPerson, on: boolean) {
    setBusy(p.id);
    setError("");
    try {
      await api(`/albums/${albumId}/people/${p.id}`, { method: "PATCH", body: { canAdd: on } });
      await onChange();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="album-people" className="mt-1">
      <SectionTitle>
        <span id="album-people">People</span>
      </SectionTitle>
      <form onSubmit={add} className="mt-2 flex flex-col gap-3">
        <div className="flex items-end gap-2 max-sm:flex-col max-sm:items-stretch">
          <Field label="Email" hint="People you’ve shared with before show up as you type." className="min-w-0 flex-1">
            <Input type="email" icon="user-plus" value={email} onChange={(e) => setEmail(e.target.value)} list="album-people-suggest" required autoComplete="off" placeholder="ananya@example.com" />
          </Field>
          <datalist id="album-people-suggest">
            {suggestions.map((g) => (
              <option key={g.id} value={g.email}>
                {g.name}
              </option>
            ))}
          </datalist>
          <Button type="submit" icon="send" loading={busy === "add"}>
            {busy === "add" ? "Sharing" : "Share"}
          </Button>
        </div>
        <Switch checked={canAdd} onCheckedChange={setCanAdd} label="Can add photos" description="Their photos go to the folder below, with their name on them." />
      </form>
      {invite && (
        <div className="mt-3 rounded-lg border border-line bg-paper p-3.5">
          <p className="text-small text-ink">
            Email isn’t set up, so send <b className="font-semibold">{invite.email}</b> this link yourself. It lets them make a guest account and open the album.
          </p>
          <div className="mt-2">
            <CopyLink url={invite.url} label="Invite link" />
          </div>
        </div>
      )}
      {error && (
        <Banner tone="bad" title="That didn’t work" className="mt-3" onDismiss={() => setError("")}>
          {error}
        </Banner>
      )}
      {people.length > 0 && (
        <ul className="mt-3">
          {people.map((p) => {
            const who = p.name ?? p.email ?? "Someone";
            return (
              <li key={p.id} className="flex items-center gap-3 border-t border-line py-3 first:border-t-0">
                <Avatar name={who} seed={p.email ?? undefined} size="md" />
                <span className="min-w-0 flex-1">
                  <b className="block ellipsis font-semibold text-ink">{who}</b>
                  <span className="block ellipsis text-small text-muted">{p.pending ? "Invited, hasn’t joined yet" : p.email}</span>
                </span>
                {p.pending && <Badge tone="warn">Invited</Badge>}
                <span className="text-small text-muted max-sm:hidden" aria-hidden="true">
                  Can add
                </span>
                <Switch checked={p.canAdd} disabled={busy === p.id} onCheckedChange={(on) => void setAdd(p, on)} aria-label={`${who} can add photos`} />
                <IconButton icon="close" label={`Stop sharing with ${who}`} dense variant="ghost" onClick={() => setRemoving(p)} />
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        tone="danger"
        title={`Stop sharing with ${removing?.name ?? removing?.email ?? "them"}?`}
        description="The album leaves their Albums. Photos they added stay in the album and in your storage."
        confirmLabel="Stop sharing"
        onConfirm={async () => {
          await api(`/albums/${albumId}/people/${removing!.id}`, { method: "DELETE" });
          await onChange();
          toast.ok("Stopped sharing");
        }}
      />
    </section>
  );
}

export function AlbumSharePanel({
  albumId,
  albumName,
  links,
  people = [],
  adding,
  onChange,
  onClose,
}: {
  albumId: number;
  albumName: string;
  links: AlbumLink[];
  people?: AlbumPerson[];
  adding?: Adding;
  onChange: () => Promise<void>;
  onClose: () => void;
}) {
  const [making, setMaking] = useState(links.length === 0);
  const [ends, setEnds] = useState(toDateInput(Date.now() + 30 * DAY));
  const [picking, setPicking] = useState(false);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [allowDownload, setAllowDownload] = useState(true);
  const [allowAdd, setAllowAdd] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const presetOn = (days: number) => ends === toDateInput(Date.now() + days * DAY);
  const custom = picking || !PRESETS.some(presetOn);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/albums/${albumId}/links`, { body: { endsAt: fromDateInput(ends), password, allowDownload, allowAdd } });
      await onChange();
      setMaking(false);
      setPassword("");
      setAllowAdd(false);
      toast.ok("Link made", { description: "Copy it and send it to the people you choose." });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <InlinePanel
      title={`Share “${albumName}”`}
      description="People you share with see the photos and videos in this album, and nothing else in your storage."
      icon="share"
      onClose={onClose}
      className="mb-5 max-w-[720px]"
    >
      <PeopleSection albumId={albumId} people={people} onChange={onChange} />

      {adding && (
        <section aria-labelledby="album-adding" className="mt-6">
          <SectionTitle>
            <span id="album-adding">Where added photos go</span>
          </SectionTitle>
          <FolderSetting albumId={albumId} albumName={albumName} adding={adding} onChange={onChange} />
        </section>
      )}

      <section aria-labelledby="album-links" className="mt-6">
        <SectionTitle>
          <span id="album-links">Links</span>
        </SectionTitle>
        {links.length > 0 && (
          <ul className="mt-2 flex flex-col gap-3">
            {links.map((l) => (
              <LinkRow key={l.id} albumId={albumId} link={l} onChange={onChange} />
            ))}
          </ul>
        )}

        {!making ? (
          <Button className="mt-4" icon="plus" onClick={() => setMaking(true)}>
            {links.length ? "Make another link" : "Make a link"}
          </Button>
        ) : (
          <form onSubmit={submit} className="mt-3 flex flex-col gap-4">
            <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
              <legend className="mb-2 p-0 text-small font-semibold text-ink">Link ends</legend>
              <div className="flex flex-wrap items-center gap-2">
                {PRESETS.map((days) => (
                  <Chip key={days} type="button" selected={!picking && presetOn(days)} onClick={() => (setPicking(false), setEnds(toDateInput(Date.now() + days * DAY)))}>
                    {days} day{days === 1 ? "" : "s"}
                  </Chip>
                ))}
                <Chip type="button" icon="calendar" selected={custom} onClick={() => setPicking(true)}>
                  Pick a date
                </Chip>
              </div>
              {custom && (
                <Field label="End date" labelHidden className="w-[200px] max-sm:w-full">
                  <Input type="date" required value={ends} min={toDateInput(Date.now() + DAY)} onChange={(e) => setEnds(e.target.value)} />
                </Field>
              )}
              <p className="flex items-start gap-2 rounded-md bg-sunken px-3 py-2 text-small text-ink" aria-live="polite">
                <Icon name="clock-end" size={16} className="mt-px shrink-0 text-muted" />
                <span className="font-semibold">{ends ? formatEnds(fromDateInput(ends)) : "Pick an end date"}.</span>
              </p>
            </fieldset>
            <Field label="Password" optional hint="People need it to open the album. Tell them yourself.">
              <Input
                type={showPassword ? "text" : "password"}
                icon="key-lock"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="off"
                end={<IconButton dense variant="ghost" icon={showPassword ? "eye-off" : "eye"} label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)} />}
              />
            </Field>
            <Switch checked={allowDownload} onCheckedChange={setAllowDownload} label="Allow downloads" description="Off means people can look but not save the originals." />
            <Switch
              checked={allowAdd}
              onCheckedChange={setAllowAdd}
              label="Let people add photos"
              description={
                adding?.folder
                  ? `They go to ${folderText(adding.folder)}, with each person’s name on them.`
                  : `They go to Albums/${albumName} unless you pick another folder above.`
              }
            />
            {error && (
              <Banner tone="bad" title="Couldn’t make the link" onDismiss={() => setError("")}>
                {error}
              </Banner>
            )}
            <div className="flex justify-end gap-2 max-sm:flex-col-reverse max-sm:items-stretch">
              {links.length > 0 && (
                <Button type="button" onClick={() => setMaking(false)}>
                  Cancel
                </Button>
              )}
              <Button type="submit" variant="primary" icon="link" loading={busy}>
                {busy ? "Making link" : "Make link"}
              </Button>
            </div>
          </form>
        )}
      </section>
    </InlinePanel>
  );
}
