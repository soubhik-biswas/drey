import { invitePublicInfo } from "@/lib/shares";
import { getSettings } from "@/lib/settings";
import { InviteForm } from "./InviteForm";
import { formatDay, formatTime, ROLE_LABEL } from "@/client/format";
import { Button, FileIcon, Mascot } from "@/components/ui";
import { AuthCard, AuthProblem, AuthShell } from "@/components/auth/AuthShell";

export const metadata = { title: "Invite" };

function zoneLabel(timeZone: string, ms: number): string {
  const city = timeZone.split("/").pop();
  if (timeZone.includes("/") && !timeZone.startsWith("Etc/") && city) return `${city.replace(/_/g, " ")} time`;
  const named = new Intl.DateTimeFormat("en-GB", { timeZone, timeZoneName: "short" }).formatToParts(new Date(ms)).find((p) => p.type === "timeZoneName");
  return named?.value ?? timeZone;
}

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const info = invitePublicInfo(token);
  const { timeZone } = getSettings();
  const tz = { timeZone };
  if (info.state !== "ok" || !("targetName" in info)) {
    const what = "targetName" in info ? `“${info.targetName}”` : "a folder";
    const endedOn = "endsAt" in info && info.endsAt ? ` on ${formatDay(info.endsAt, tz)}` : "";
    const title =
      info.state === "used"
        ? "This invitation was already used"
        : info.state === "stopped"
          ? "This invitation was stopped"
          : info.state === "unknown"
            ? "This invitation link isn’t valid"
            : "This invitation has ended";
    const reason =
      info.state === "used"
        ? "If that was you, just sign in with the account you made."
        : info.state === "stopped"
          ? `${info.ownerName} stopped sharing ${what}. Ask them to share it again.`
          : info.state === "unknown"
            ? "The link may be incomplete. Check that you copied all of it."
            : `${info.ownerName}’s invitation to ${what} ended${endedOn}. Ask them to extend it and you’ll get a new invite.`;
    const mail = info.ownerEmail ? `mailto:${info.ownerEmail}?subject=${encodeURIComponent(`Drey access to ${"targetName" in info ? info.targetName : "a share"}`)}` : null;
    const signInFirst = info.state === "used" || !mail;
    return (
      <AuthShell>
        <AuthProblem
          mascot={<Mascot pose={info.state === "ended" ? "goodbye" : "confused"} size={90} drawKey={`invite-${info.state}`} />}
          title={title}
          action={
            signInFirst ? (
              <Button variant="primary" size="lg" href="/signin" className="max-sm:w-full">
                Sign in
              </Button>
            ) : (
              <Button variant="primary" size="lg" href={mail!} icon="mail" className="max-sm:w-full">
                Ask {info.ownerName} for access
              </Button>
            )
          }
          footnote={
            signInFirst ? (
              mail && (
                <>
                  Not you?{" "}
                  <a href={mail} className="underline underline-offset-[3px]">
                    Tell {info.ownerName}
                  </a>
                </>
              )
            ) : (
              <>
                Already have an account?{" "}
                <a href="/signin" className="underline underline-offset-[3px]">
                  Sign in
                </a>
              </>
            )
          }
        >
          <p>{reason}</p>
        </AuthProblem>
        <p className="mt-6 text-center text-caption text-muted">{info.dreyName}</p>
      </AuthShell>
    );
  }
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
                  ? `${info.stats.photos.toLocaleString()} photos · ${info.stats.videos.toLocaleString()} videos · ${info.stats.items.toLocaleString()} files in all`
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
          {info.message && (
            <blockquote className="mt-3 font-hand text-[17px] leading-[1.4] text-ink">
              “{info.message}” <span className="text-muted">— {info.ownerName}</span>
            </blockquote>
          )}
        </section>

        <InviteForm token={token} email={info.email ?? ""} />
      </AuthCard>
      <p className="mx-auto mt-6 max-w-[440px] text-center text-small text-muted">
        This Drey belongs to {info.ownerName}. Files you add are kept in their own Amazon S3 storage.
      </p>
    </AuthShell>
  );
}
