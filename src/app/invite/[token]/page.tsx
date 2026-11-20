import { invitePublicInfo } from "@/lib/shares";
import { InviteForm } from "./InviteForm";
import { formatDate, ROLE_LABEL } from "@/client/format";

export const metadata = { title: "Invite" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const info = invitePublicInfo(token);
  if (info.state !== "ok" || !("targetName" in info)) {
    const what = "targetName" in info ? `“${info.targetName}”` : "a folder";
    const until = "endsAt" in info && info.endsAt ? ` until ${formatDate(info.endsAt)}` : "";
    const reason =
      info.state === "used"
        ? "This invite link was already used. Sign in with the account you made."
        : info.state === "stopped"
          ? "The owner stopped this share."
          : info.state === "unknown"
            ? "This invite link isn't valid."
            : `${info.ownerName} shared ${what} with you${until}.`;
    const mail = info.ownerEmail ? `mailto:${info.ownerEmail}?subject=${encodeURIComponent(`Drey access to ${"targetName" in info ? info.targetName : "a share"}`)}` : null;
    return (
      <main style={{ maxWidth: 520, margin: "40px auto", padding: 16 }} className="stack">
        <h1>{info.state === "used" ? "This invite was already used" : "This invite has ended"}</h1>
        <p>{reason} Ask them to extend it and you'll get a new invite.</p>
        <div className="row">
          {mail && <a href={mail}>Ask {info.ownerName} for access</a>}
          <a href="/signin">Sign in</a>
        </div>
        <p className="muted">Other reasons you might see this page: the owner stopped the share, or the invite link was already used on another device.</p>
        <p className="muted">{info.dreyName}</p>
      </main>
    );
  }
  return (
    <main style={{ maxWidth: 560, margin: "40px auto", padding: 16 }} className="stack">
      <p className="muted">{info.dreyName}</p>
      <h1>
        {info.ownerName} invited you to {info.targetType === "file" ? "a file" : info.targetType === "bucket" ? "a whole bucket" : "a folder"}
      </h1>
      <h2>{info.targetName}</h2>
      {info.stats && (
        <p>
          {info.stats.photos.toLocaleString()} photos · {info.stats.videos.toLocaleString()} videos · {info.stats.items.toLocaleString()} files in all
        </p>
      )}
      <p>
        <strong>Your role: {ROLE_LABEL[info.role]}.</strong> {info.roleText}
      </p>
      <p>
        <strong>Access ends {formatDate(info.endsAt)}.</strong> {info.ownerName} can extend it.
      </p>
      {info.message && <blockquote>“{info.message}”</blockquote>}
      <InviteForm token={token} email={info.email ?? ""} />
      <p className="muted">This Drey belongs to {info.ownerName}. Files you add are stored in their S3 bucket.</p>
    </main>
  );
}
