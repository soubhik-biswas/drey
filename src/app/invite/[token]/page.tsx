import { invitePublicInfo } from "@/lib/shares";
import { getSettings } from "@/lib/settings";
import { currentUser } from "@/lib/server-session";
import { zoneLabel } from "@/client/time-zones";
import { InviteForm } from "./InviteForm";
import { formatDay, formatTime, plural, ROLE_LABEL } from "@/client/format";
import { Button, FileIcon, Mascot } from "@/components/ui";
import { AuthCard, AuthProblem, AuthShell } from "@/components/auth/AuthShell";

export const metadata = { title: "Invite" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const info = invitePublicInfo(token);
  const { timeZone } = getSettings();
  const tz = { timeZone };
  if (info.state !== "ok") {
    const replaced = info.state === "replaced";
    return (
      <AuthShell>
        <AuthProblem
          mascot={<Mascot pose="confused" size={90} drawKey={`invite-${info.state}`} />}
          title={replaced ? "This invitation was replaced" : "This invitation isn’t valid"}
          action={
            <Button variant="primary" size="lg" href="/signin" className="max-sm:w-full">
              Sign in
            </Button>
          }
          footnote="If you already set up your account, sign in to see what was shared with you."
        >
          <p>{replaced ? "This invitation was replaced by a newer one. Use the latest link you were sent." : "This invitation isn’t valid. Ask the person who invited you for a new one."}</p>
        </AuthProblem>
      </AuthShell>
    );
  }
  const viewer = await currentUser();
  if (viewer?.role === "owner") {
    return (
      <AuthShell>
        <AuthProblem
          mascot={<Mascot pose="hello" size={90} drawKey="invite-owner" />}
          title="This is your guest’s invitation"
          action={
            <Button variant="primary" size="lg" href="/people" className="max-sm:w-full">
              Back to People
            </Button>
          }
        >
          <p>You’re signed in as the owner. Open this in a private window to see what your guest sees.</p>
        </AuthProblem>
        <p className="mt-6 text-center text-caption text-muted">{info.dreyName}</p>
      </AuthShell>
    );
  }
  const adds = info.role === "uploader" || info.role === "editor";
  const kind = info.targetType === "file" ? "a file" : info.targetType === "bucket" ? "a whole drive" : "a folder";
  return (
    <AuthShell width="wide">
      <AuthCard>
        <div className="flex flex-col items-center text-center">
          <Mascot pose="hello" size={90} drawKey="invite-hello" />
          <p className="mt-1.5 text-label tracking-[0.06em] text-muted uppercase">{info.dreyName}</p>
          <h1 className="mt-1.5 font-hand text-hand-lg text-ink text-balance">
            {info.ownerName} shared <span className="marker">{info.targetName}</span> with you
          </h1>
        </div>

        <section aria-label="What you’re invited to" className="mt-5 rounded-lg border border-line bg-paper p-4 motion-safe:animate-rise-in">
          <div className="flex items-center gap-3">
            <FileIcon kind={info.targetType === "file" ? "file" : "folder"} />
            <div className="min-w-0 flex-1">
              <p className="ellipsis font-semibold text-ink" title={info.targetName}>
                {info.targetName}
              </p>
              <p className="text-small text-muted">
                {info.stats
                  ? `${plural(info.stats.photos, "photo")} · ${plural(info.stats.videos, "video")} · ${plural(info.stats.items, "file")} in all`
                  : `${info.ownerName} invited you to ${kind}`}
              </p>
            </div>
          </div>
          <dl className="mt-3.5 grid grid-cols-2 gap-3 text-body">
            <div>
              <dt className="text-label tracking-[0.06em] text-muted uppercase">Your role</dt>
              <dd className="mt-0.5 font-semibold text-ink">{ROLE_LABEL[info.role]}</dd>
              <dd className="text-small text-muted">{info.roleText}</dd>
            </div>
            <div>
              <dt className="text-label tracking-[0.06em] text-muted uppercase">Until</dt>
              <dd className="mt-0.5 font-semibold text-ink">{formatDay(info.endsAt, tz)}</dd>
              <dd className="text-small text-muted">
                Access ends at {formatTime(info.endsAt, tz)} {zoneLabel(timeZone, info.endsAt)}. {info.ownerName} can extend it.
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-small text-muted">
            This invitation works until {formatDay(info.linkEndsAt, tz)}, {formatTime(info.linkEndsAt, tz)}. After that, ask {info.ownerName} for a new one.
          </p>
          {info.message && (
            <blockquote className="mt-3 font-hand text-[17px] leading-[1.4] text-ink">
              “{info.message}” <span className="text-muted">— {info.ownerName}</span>
            </blockquote>
          )}
        </section>

        <InviteForm token={token} email={info.email ?? ""} />
      </AuthCard>
      <p className="mx-auto mt-6 max-w-[440px] text-center text-small text-muted">
        This Drey belongs to {info.ownerName}.{adds ? " Files you add are kept in their own storage." : ""}
      </p>
    </AuthShell>
  );
}
