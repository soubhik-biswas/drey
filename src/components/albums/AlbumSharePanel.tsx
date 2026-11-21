"use client";

import { useState } from "react";
import { api, errorText } from "@/client/api";
import { formatDateTime, formatEnds, formatRelative, fromDateInput, toDateInput } from "@/client/format";
import { Badge, Banner, Button, Chip, ConfirmDialog, Field, Icon, IconButton, InlinePanel, Input, Switch, toast } from "@/components/ui";
import { CopyLink } from "@/components/sharing/CopyLink";
import type { AlbumLink } from "./types";

const DAY = 86400_000;
const PRESETS = [1, 7, 30, 90];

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

export function AlbumSharePanel({ albumId, albumName, links, onChange, onClose }: { albumId: number; albumName: string; links: AlbumLink[]; onChange: () => Promise<void>; onClose: () => void }) {
  const [making, setMaking] = useState(links.length === 0);
  const [ends, setEnds] = useState(toDateInput(Date.now() + 30 * DAY));
  const [picking, setPicking] = useState(false);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [allowDownload, setAllowDownload] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const presetOn = (days: number) => ends === toDateInput(Date.now() + days * DAY);
  const custom = picking || !PRESETS.some(presetOn);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/albums/${albumId}/links`, { body: { endsAt: fromDateInput(ends), password, allowDownload } });
      await onChange();
      setMaking(false);
      setPassword("");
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
      description="Anyone with the link sees the photos and videos in this album, and nothing else in your storage."
      icon="share"
      onClose={onClose}
      className="mb-5 max-w-[720px]"
    >
      {links.length > 0 && (
        <ul className="mt-4 flex flex-col gap-3">
          {links.map((l) => (
            <LinkRow key={l.id} albumId={albumId} link={l} onChange={onChange} />
          ))}
        </ul>
      )}

      {!making ? (
        <Button className="mt-4" icon="plus" onClick={() => setMaking(true)}>
          Make another link
        </Button>
      ) : (
        <form onSubmit={submit} className="mt-4 flex flex-col gap-4">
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
    </InlinePanel>
  );
}
