"use client";

import { useEffect, useId, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatEnds, fromDateInput, ROLE_LABEL, ROLE_TEXT, toDateInput } from "@/client/format";
import { deviceTimeZone, zoneLabel } from "@/client/time-zones";
import {
  Avatar,
  Badge,
  Banner,
  Button,
  Chip,
  Dialog,
  DialogClose,
  Field,
  Icon,
  IconButton,
  Input,
  Segmented,
  SectionTitle,
  Select,
  Sheet,
  SkeletonRows,
  MiddleEllipsis,
  Switch,
  Textarea,
  useMediaQuery,
} from "@/components/ui";
import { PathText } from "@/components/admin/PathText";
import { CopyLink } from "@/components/sharing/CopyLink";
import { PausedMark } from "@/components/sharing/PausedMark";
import { RoleSelect, ShareManage, useShareActions } from "@/components/sharing/ShareManage";
import { DAY, endsPhrase, isOver, lastUsed, lastUsedTitle, linkCounts, roleOf, whoOf } from "@/components/sharing/text";
import { RequestForm } from "@/components/requests/RequestForm";

export type Share = {
  id: number;
  bucketId: number;
  bucketName?: string;
  target: string;
  targetType: string;
  targetName: string;
  kind: "user" | "link";
  role: string;
  endsAt: number;
  createdAt: number;
  pausedAt?: number | null;
  status: string;
  endingSoon?: boolean;
  hasPassword: boolean;
  allowDownload: boolean;
  lastUsedAt: number | null;
  views?: number | null;
  downloads?: number | null;
  lastViewedAt?: number | null;
  statsSince?: number | null;
  message: string | null;
  url: string | null;
  person: { id: number | null; name: string | null; email: string | null } | null;
  group?: { id: number; name: string } | null;
  invite?: { endsAt: number | null; byEmail: boolean } | null;
};

const PRESETS = [1, 7, 30, 90];

// An address under /invite/ sets up a new guest; anyone who already has an account just signs in.
function inviteMadeText(r: { url: string; emailed: boolean }): string | null {
  const fresh = r.url.includes("/invite/");
  if (r.emailed) return fresh ? "The link in the email works for 7 days. You can also pass this one on yourself:" : null;
  return fresh ? "Email isn’t set up, so copy this link and send it yourself. It works for 7 days." : "Email isn’t set up, so tell them yourself. They sign in here:";
}

export function ShareRow({ share, onChange }: { share: Share; onChange: () => void }) {
  const actions = useShareActions(share, onChange);
  const [open, setOpen] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const link = share.kind === "link";
  const who = whoOf(share);
  const stopped = share.status === "stopped";
  const bits = [
    link ? null : share.person?.name ? share.person.email : null,
    endsPhrase(share),
    share.hasPassword ? "Password on" : null,
    link ? (share.allowDownload ? "Downloads allowed" : "View only") : null,
    linkCounts(share),
  ].filter(Boolean);

  return (
    <li className={link ? "mt-3 rounded-lg border border-line bg-paper p-3.5" : "border-t border-line py-2.5 first:border-t-0"}>
      <div className="flex items-center gap-3">
        {link ? (
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sunken text-muted">
            <Icon name="link" size={16} />
          </span>
        ) : (
          <Avatar name={who} seed={share.person?.email ?? who} size="md" decorative />
        )}
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 font-semibold text-ink">
            <span className="ellipsis">{who}</span>
            {share.status === "pending" && <Badge tone="warn">Invite pending</Badge>}
            {share.status === "paused" && <PausedMark />}
            {isOver(share) && <Badge tone="bad">{stopped ? "Stopped" : "Ended"}</Badge>}
          </p>
          <p className="text-caption font-normal text-muted">
            {bits.join(" · ")}
            <span title={lastUsedTitle(share)}> · Last used {lastUsed(share).toLowerCase()}</span>
          </p>
        </div>
        {stopped ? (
          <Badge>{roleOf(share.role)}</Badge>
        ) : (
          <RoleSelect share={share} actions={actions} size="sm" />
        )}
        {!stopped && (
          <IconButton
            dense
            icon={open ? "chev-d" : "settings"}
            label={open ? `Close settings for ${who}` : `Settings for ${who}`}
            aria-expanded={open}
            onClick={() => (setOpen(!open), setConfirmStop(false))}
          />
        )}
      </div>
      {link && !stopped && share.url && (
        <div className="mt-3">
          <CopyLink url={share.url} title={share.targetName} />
        </div>
      )}
      {open && (
        <div className="mt-3 rounded-lg border border-line bg-surface p-4">
          <ShareManage share={share} actions={actions} confirmStop={confirmStop} onConfirmStop={setConfirmStop} />
        </div>
      )}
      {!open && actions.error && (
        <p role="alert" className="mt-2 flex items-center gap-1.5 text-small text-bad">
          <Icon name="error" size={16} />
          {actions.error}
        </p>
      )}
    </li>
  );
}

export function ShareDialog({
  bucketId,
  target,
  targetName,
  onClose,
  initialKind = "user",
}: {
  bucketId: number;
  target: string;
  targetName: string;
  onClose: () => void;
  initialKind?: "user" | "link" | "request";
}) {
  const isFile = target !== "" && !target.endsWith("/");
  const formId = useId();
  const wide = useMediaQuery("(min-width: 768px)");
  const [shares, setShares] = useState<Share[] | null>(null);
  const [owner, setOwner] = useState<{ name: string; email: string } | null>(null);
  const [mail, setMail] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [kind, setKind] = useState<"user" | "link" | "request">(isFile && initialKind === "request" ? "user" : initialKind);
  const [requestBusy, setRequestBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("viewer");
  const [ends, setEnds] = useState(toDateInput(Date.now() + 30 * DAY));
  const [picking, setPicking] = useState(false);
  const [more, setMore] = useState(false);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState("");
  const [allowDownload, setAllowDownload] = useState(true);
  const [result, setResult] = useState<{ url: string; emailed: boolean; kind: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () => {
    setLoadError("");
    return api<{ shares: Share[]; owner: { name: string; email: string }; mail?: boolean }>(`/shares?bucket=${bucketId}&target=${encodeURIComponent(target)}`)
      .then((r) => (setShares(r.shares), setOwner(r.owner), setMail(r.mail !== false)))
      .catch((err) => setLoadError(errorText(err)));
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bucketId, target]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const r = await api("/shares", { body: { bucket: bucketId, target, kind, email, role, endsAt: fromDateInput(ends), password, message, allowDownload } });
      setResult({ url: r.url, emailed: r.emailed, kind });
      setEmail("");
      setPassword("");
      setMessage("");
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const presetOn = (days: number) => ends === toDateInput(Date.now() + days * DAY);
  const custom = picking || !PRESETS.some(presetOn);
  const tz = zoneLabel(deviceTimeZone());
  const title = (
    <span className="flex min-w-0 items-baseline gap-[0.3em]">
      <span className="shrink-0">{kind === "request" ? "Ask for files in" : "Share"}</span>
      <MiddleEllipsis text={targetName} tail={10} className="min-w-0" />
    </span>
  );
  const description = target ? <PathText path={target} className="text-small" /> : "Everything in this drive";

  const modes = (
    <Segmented
      aria-label="How to share"
      value={kind}
      onValueChange={(v) => (setKind(v), setResult(null))}
      options={[
        { value: "user", label: wide || isFile ? "Invite people" : "Invite", icon: "user-plus" },
        { value: "link", label: wide || isFile ? "Make a link" : "Link", icon: "link" },
        ...(isFile ? [] : [{ value: "request" as const, label: "Ask for files", icon: "inbox-in" as const }]),
      ]}
      className="self-start max-sm:self-stretch"
    />
  );

  const body = kind === "request" ? (
    <div className="flex flex-col gap-4">
      {modes}
      <div>
        <RequestForm formId={formId} bucketId={bucketId} target={target} targetName={targetName} onBusy={setRequestBusy} />
      </div>
    </div>
  ) : (
    <>
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4">
        {modes}

        <div className="flex items-start gap-2 max-sm:flex-col max-sm:items-stretch">
          {kind === "user" && (
            <Field label="Email" className="flex-1">
              <Input type="email" required icon="mail" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
          )}
          <Field label="Role" className={kind === "user" ? "sm:w-[170px]" : "sm:w-[220px]"}>
            <Select block value={role} onChange={(e) => setRole(e.target.value)}>
              {Object.keys(ROLE_TEXT).map((r) => (
                <option key={r} value={r} disabled={r === "uploader" && isFile}>
                  {ROLE_LABEL[r]}
                  {r === "uploader" && isFile ? " (folders only)" : ""}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {kind === "user" && !mail && (
          <p className="-mt-2 flex items-start gap-2 text-small text-muted">
            <Icon name="link" size={16} className="mt-px shrink-0" />
            <span>Email isn’t set up, so you’ll get a link to copy and send to them yourself.</span>
          </p>
        )}
        <p className="-mt-2 text-small text-muted">
          <span className="font-semibold text-ink">{ROLE_LABEL[role]}</span> {ROLE_TEXT[role]}
          {isFile && " Uploader is for folders only."}
        </p>

        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="mb-2 p-0 text-small font-semibold text-ink">Access ends</legend>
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
            <span>
              <span className="font-semibold">{ends ? formatEnds(fromDateInput(ends)) : "Pick an end date"}.</span>{" "}
              <span className="text-muted">
                Times are in {tz}. Every share ends; you can extend it any time.
              </span>
            </span>
          </p>
        </fieldset>

        <div>
          <Button type="button" variant="ghost" size="sm" icon={more ? "chev-d" : "chev-r"} aria-expanded={more} onClick={() => setMore(!more)}>
            More options
          </Button>
        </div>
        {more && (
          <div className="flex flex-col gap-4 rounded-lg border border-line bg-paper p-4 motion-safe:animate-rise-in">
            {kind === "link" && (
              <>
                <Field label="Password" optional hint="People need it to open the link. Tell them yourself.">
                  <Input
                    type={showPassword ? "text" : "password"}
                    icon="key-lock"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="off"
                    end={
                      <IconButton
                        dense
                        variant="ghost"
                        icon={showPassword ? "eye-off" : "eye"}
                        label={showPassword ? "Hide password" : "Show password"}
                        onClick={() => setShowPassword(!showPassword)}
                      />
                    }
                  />
                </Field>
                <Switch
                  checked={allowDownload}
                  onCheckedChange={setAllowDownload}
                  label="Allow downloads"
                  description={allowDownload ? "People can save the files." : "People can only view the files here."}
                />
              </>
            )}
            <Field label={kind === "user" ? "Note in the invite" : "Note on the link page"} optional>
              <Textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={2} />
            </Field>
          </div>
        )}

        {error && <Banner tone="bad">{error}</Banner>}
        {result &&
          (result.kind === "link" ? (
            <Banner tone="ok" title="Link made">
              <span className="mb-2 block">Send it to anyone you want to see this.</span>
              <CopyLink url={result.url} title={targetName} />
            </Banner>
          ) : (
            <Banner tone="ok" title={result.emailed ? "Invite sent by email" : "Invite made"}>
              {inviteMadeText(result) && <span className="mb-2 block">{inviteMadeText(result)}</span>}
              <span className="mt-2 block">
                <CopyLink url={result.url} label="Invite link" title={targetName} />
              </span>
            </Banner>
          ))}
      </form>

      <SectionTitle className="mt-6 mb-1">People with access</SectionTitle>
      <ul className="m-0 list-none p-0">
        <li className="flex items-center gap-3 py-2.5">
          {owner ? <Avatar name={owner.name || owner.email} seed={owner.email} size="md" decorative /> : <span aria-hidden="true" className="size-8 shrink-0 rounded-full bg-sunken" />}
          <div className="min-w-0 flex-1">
            <p className="ellipsis font-semibold text-ink">{owner?.name ? `${owner.name} (you)` : "You"}</p>
            <p className="text-caption font-normal text-muted">Owner · everything</p>
          </div>
          <Badge>Owner</Badge>
        </li>
      </ul>
      {loadError ? (
        <Banner
          tone="bad"
          action={
            <Button size="sm" type="button" icon="refresh" onClick={() => void load()}>
              Try again
            </Button>
          }
        >
          {loadError}
        </Banner>
      ) : shares === null ? (
        <SkeletonRows rows={2} label="Loading who has access" />
      ) : shares.length ? (
        <ul className="m-0 list-none border-t border-line p-0">
          {shares.map((s) => (
            <ShareRow key={s.id} share={s} onChange={load} />
          ))}
        </ul>
      ) : (
        <p className="border-t border-line pt-3 text-small text-muted">Not shared with anyone else yet.</p>
      )}
    </>
  );

  const footer = (
    <>
      <DialogClose>Done</DialogClose>
      {kind === "request" ? (
        <Button type="submit" form={formId} variant="primary" icon="inbox-in" loading={requestBusy} disabled={requestBusy}>
          {requestBusy ? "Making request link" : "Make request link"}
        </Button>
      ) : (
        <Button type="submit" form={formId} variant="primary" icon={kind === "user" ? "send" : "link"} loading={busy} disabled={busy}>
          {kind === "user" ? (mail ? (busy ? "Sending invite" : "Send invite") : busy ? "Making invite" : "Make invite link") : busy ? "Making link" : "Make link"}
        </Button>
      )}
    </>
  );

  const onOpenChange = (o: boolean) => {
    if (!o) onClose();
  };

  return wide ? (
    <Dialog open onOpenChange={onOpenChange} size="wide" title={title} description={description} footer={footer}>
      {body}
    </Dialog>
  ) : (
    <Sheet open onOpenChange={onOpenChange} side="bottom" title={title} description={description} footer={footer}>
      {body}
    </Sheet>
  );
}
