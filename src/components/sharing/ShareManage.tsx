"use client";

import { useState } from "react";
import { api, errorText } from "@/client/api";
import { formatDateTime, formatEnds, formatRelative, formatShortDate, formatWhen, ROLE_LABEL, ROLE_TEXT } from "@/client/format";
import { Banner, Button, Field, InlinePanel, Select, Switch, toast } from "@/components/ui";
import type { Share } from "@/components/ShareDialog";
import { CopyLink } from "./CopyLink";
import { EndDateChoice } from "./EndDateChoice";
import { extendBy, formatNumber, inviteLinkText, inviteLinkTitle, invitePendingText, isOver, whoOf, type InviteLinkResult } from "./text";

export type ShareActions = ReturnType<typeof useShareActions>;

export function useShareActions(share: Share, onChange: () => void) {
  const [role, setRole] = useState(share.role);
  const [savedRole, setSavedRole] = useState(share.role);
  // A reload or a change made elsewhere replaces the role picked here.
  if (savedRole !== share.role) {
    setSavedRole(share.role);
    setRole(share.role);
  }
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
    setRole: async (next: string) => {
      const before = role;
      setRole(next);
      if (!(await save({ role: next }, "role"))) setRole(before);
    },
    extend: async (days: number) => {
      const next = extendBy(share.endsAt, days);
      if (await save({ endsAt: next }, "extend")) toast.ok("Extended", { description: formatEnds(next) });
    },
    setEnds: async (endsAt: number) => {
      const ok = await save({ endsAt }, "ends");
      if (ok) toast.ok("End date saved", { description: formatEnds(endsAt) });
      return ok;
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
      onChange={(e) => void actions.setRole(e.target.value)}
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

export function EndSharingConfirm({ share, actions, onCancel, title }: { share: Share; actions: ShareActions; onCancel: () => void; title?: string }) {
  return (
    <InlinePanel
      tone="bad"
      icon="link-off"
      title={title ?? (share.kind === "link" ? "End this link?" : `End sharing with ${whoOf(share)}?`)}
      description="Access stops straight away. Anything they added stays in your storage."
      footer={
        <>
          <Button type="button" autoFocus onClick={onCancel}>
            Keep sharing
          </Button>
          <Button type="button" variant="danger" icon="link-off" loading={actions.busy === "stop"} onClick={() => void actions.stop()}>
            End sharing
          </Button>
        </>
      }
    />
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
  const stopped = share.status === "stopped";
  const paused = share.status === "paused" && !!share.pausedAt;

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

          <EndDateChoice label="Access ends" endsAt={share.endsAt} busy={actions.busy === "ends"} onSave={actions.setEnds} />

          {confirmStop ? (
            <EndSharingConfirm share={share} actions={actions} onCancel={() => onConfirmStop(false)} />
          ) : (
            <div>
              <Button type="button" variant="ghost" icon="link-off" onClick={() => onConfirmStop(true)}>
                End sharing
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
