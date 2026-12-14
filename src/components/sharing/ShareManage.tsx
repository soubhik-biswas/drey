"use client";

import { useState } from "react";
import { api, errorText } from "@/client/api";
import { formatDateTime, formatEnds, formatRelative, formatShortDate, formatWhen, fromDateInput, ROLE_LABEL, ROLE_TEXT, toDateInput } from "@/client/format";
import { Banner, Button, Field, InlinePanel, Input, Select, Switch, toast } from "@/components/ui";
import type { Share } from "@/components/ShareDialog";
import { CopyLink } from "./CopyLink";
import { DAY, extendTarget, formatNumber, inviteLinkText, inviteLinkTitle, invitePendingText, isOver, whoOf, type InviteLinkResult } from "./text";

export type ShareActions = ReturnType<typeof useShareActions>;

export function useShareActions(share: Share, onChange: () => void) {
  const [role, setRole] = useState(share.role);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [resent, setResent] = useState<InviteLinkResult | null>(null);

  async function run(what: string, fn: () => Promise<unknown>) {
    setError("");
    setBusy(what);
    try {
      await fn();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setBusy(null);
    }
  }

  const save = (patch: Record<string, unknown>, what = "save") =>
    run(what, async () => {
      await api(`/shares/${share.id}`, { method: "PATCH", body: patch });
      onChange();
    });

  return {
    role,
    error,
    busy,
    resent,
    clearError: () => setError(""),
    save,
    setRole: (next: string) => {
      setRole(next);
      void save({ role: next }, "role");
    },
    extend: async () => {
      const next = extendTarget(share);
      if (await save({ endsAt: next }, "extend")) toast.ok("Extended", { description: formatEnds(next) });
    },
    setPaused: async (on: boolean) => {
      if (await save({ paused: on }, on ? "pause" : "resume"))
        toast.ok(on ? "Link paused" : "Link is back on", { description: on ? "People see a paused page until you resume it." : "The same address works again." });
    },
    stop: () =>
      run("stop", async () => {
        await api(`/shares/${share.id}`, { method: "DELETE", body: {} });
        onChange();
      }),
    resend: () =>
      run("resend", async () => {
        const r = await api(`/shares/${share.id}/resend`, { body: {} });
        setResent({ url: r.url, endsAt: r.endsAt ?? null, emailed: !!r.emailed, replaced: true });
        onChange();
      }),
    copyInvite: () =>
      run("copy-invite", async () => {
        const r = await api(`/shares/${share.id}/invite-link`, { body: {} });
        setResent({ url: r.url, endsAt: r.endsAt ?? null, emailed: false, replaced: false });
        onChange();
      }),
  };
}

export function RoleSelect({ share, actions, size = "default", block }: { share: Share; actions: ShareActions; size?: "sm" | "default"; block?: boolean }) {
  return (
    <Select
      size={size}
      block={block}
      aria-label={`Role for ${whoOf(share)}`}
      value={actions.role}
      disabled={actions.busy === "role"}
      onChange={(e) => actions.setRole(e.target.value)}
    >
      {Object.keys(ROLE_TEXT)
        .filter((r) => r !== "uploader" || share.targetType !== "file")
        .map((r) => (
          <option key={r} value={r}>
            {ROLE_LABEL[r]}
          </option>
        ))}
    </Select>
  );
}

export function ShareError({ actions }: { actions: ShareActions }) {
  if (!actions.error) return null;
  return (
    <Banner tone="bad" onDismiss={actions.clearError}>
      {actions.error}
    </Banner>
  );
}

function Stat({ label, value, title, className = "" }: { label: string; value: string; title?: string; className?: string }) {
  return (
    <div className={`min-w-0 rounded-md border border-line bg-paper px-3 py-2.5 ${className}`}>
      <dt className="text-caption text-muted">{label}</dt>
      <dd className="mt-0.5 text-h3 text-ink ellipsis tnum" title={title}>
        {value}
      </dd>
    </div>
  );
}

export function LinkStats({ share }: { share: Share }) {
  const lastViewed = share.lastViewedAt ? formatRelative(share.lastViewedAt) : "Never";
  return (
    <section aria-label="Link statistics">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Stat label="Views" value={formatNumber(share.views ?? 0)} />
        <Stat label="Downloads" value={formatNumber(share.downloads ?? 0)} />
        <Stat
          label="Last opened"
          value={lastViewed.charAt(0).toUpperCase() + lastViewed.slice(1)}
          title={share.lastViewedAt ? formatDateTime(share.lastViewedAt) : undefined}
          className="col-span-2 sm:col-span-1"
        />
      </dl>
      <p className="mt-2 text-caption text-muted">
        {share.statsSince ? `Counting since ${formatShortDate(share.statsSince)}. ` : ""}Each visit counts once, a zip counts as one download, and your visits while signed in aren&rsquo;t counted.
      </p>
    </section>
  );
}

export function ShareManage({
  share,
  actions,
  showRole,
  showLink,
  confirmStop,
  onConfirmStop,
}: {
  share: Share;
  actions: ShareActions;
  showRole?: boolean;
  showLink?: boolean;
  confirmStop: boolean;
  onConfirmStop: (on: boolean) => void;
}) {
  const [ends, setEnds] = useState(toDateInput(share.endsAt));
  const [savedEnd, setSavedEnd] = useState(share.endsAt);
  // An extend or save elsewhere moves the saved date; drop the stale draft with it.
  if (savedEnd !== share.endsAt) {
    setSavedEnd(share.endsAt);
    setEnds(toDateInput(share.endsAt));
  }
  const stopped = share.status === "stopped";
  const paused = share.status === "paused" && !!share.pausedAt;
  const who = whoOf(share);
  const next = extendTarget(share);
  const dateChanged = ends !== toDateInput(share.endsAt);

  return (
    <div className="flex flex-col gap-4 motion-safe:animate-rise-in">
      {share.status === "pending" && (
        <Banner
          tone="warn"
          title="Invite not accepted yet"
          action={
            <span className="flex flex-wrap gap-2">
              <Button size="sm" type="button" icon="copy" loading={actions.busy === "copy-invite"} onClick={() => void actions.copyInvite()}>
                Copy invite link
              </Button>
              {share.invite?.byEmail && (
                <Button size="sm" type="button" icon="send" loading={actions.busy === "resend"} onClick={() => void actions.resend()}>
                  Resend invite
                </Button>
              )}
            </span>
          }
        >
          {invitePendingText(share)}
        </Banner>
      )}
      {actions.resent && (
        <Banner tone={actions.resent.emailed ? "ok" : "info"} title={inviteLinkTitle(actions.resent)}>
          <span className="mb-2 block">{inviteLinkText(actions.resent)}</span>
          <CopyLink url={actions.resent.url} label="Invite link" title={share.targetName} />
        </Banner>
      )}

      {paused && (
        <Banner
          tone="neutral"
          icon="pause"
          title={`Paused since ${formatWhen(share.pausedAt!, { style: "sentence" })}`}
          action={
            <Button size="sm" type="button" icon="play" loading={actions.busy === "resume"} onClick={() => void actions.setPaused(false)}>
              Resume link
            </Button>
          }
        >
          People who open it see a paused page. Resume to turn the same address back on.
        </Banner>
      )}

      {showLink && !stopped && share.url && <CopyLink url={share.url} title={share.targetName} />}

      {share.kind === "link" && share.views != null && <LinkStats share={share} />}

      {!stopped && (
        <>
          {share.kind === "link" && !isOver(share) && !paused && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <Button type="button" icon="pause" loading={actions.busy === "pause"} onClick={() => void actions.setPaused(true)}>
                Pause link
              </Button>
              <span className="text-small text-muted">Turns it off for now; the address stays the same.</span>
            </div>
          )}

          {share.kind === "link" && (
            <Switch
              checked={share.allowDownload}
              disabled={actions.busy === "save"}
              onCheckedChange={(on) => void actions.save({ allowDownload: on })}
              label="Allow downloads"
              description={share.allowDownload ? "People can save the files." : "People can only view the files here."}
            />
          )}

          {showRole && (
            <Field label="Role" hint={ROLE_TEXT[actions.role]}>
              <RoleSelect share={share} actions={actions} block />
            </Field>
          )}

          <Field label="Access ends" hint={dateChanged ? formatEnds(fromDateInput(ends)) : formatEnds(share.endsAt)}>
            <div className="flex flex-wrap items-center gap-2">
              <Input type="date" value={ends} min={toDateInput(Date.now() + DAY)} onChange={(e) => setEnds(e.target.value)} className="w-[180px] max-sm:flex-1" />
              <Button type="button" disabled={!dateChanged || !ends} loading={actions.busy === "save" && dateChanged} onClick={() => void actions.save({ endsAt: fromDateInput(ends) })}>
                Save end date
              </Button>
            </div>
          </Field>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button type="button" icon="clock-end" loading={actions.busy === "extend"} onClick={() => void actions.extend()}>
              Extend 30 days
            </Button>
            <span className="text-small text-muted">New end: {formatEnds(next).replace(/^Ends /, "")}</span>
          </div>

          {confirmStop ? (
            <InlinePanel
              tone="bad"
              icon="link-off"
              title={share.kind === "link" ? "Stop this link?" : `Stop sharing with ${who}?`}
              description="Access stops straight away. Anything they added stays in your storage."
              onClose={() => onConfirmStop(false)}
              footer={
                <>
                  <Button type="button" onClick={() => onConfirmStop(false)}>
                    Keep sharing
                  </Button>
                  <Button type="button" variant="danger" icon="link-off" loading={actions.busy === "stop"} onClick={() => void actions.stop()}>
                    Stop sharing
                  </Button>
                </>
              }
            />
          ) : (
            <div>
              <Button type="button" variant="ghost" icon="link-off" onClick={() => onConfirmStop(true)}>
                Stop sharing
              </Button>
            </div>
          )}
        </>
      )}

      {isOver(share) && !stopped && <p className="text-small text-muted">This share has ended. Extend it to turn access back on.</p>}
      <ShareError actions={actions} />
    </div>
  );
}
