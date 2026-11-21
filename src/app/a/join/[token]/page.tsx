import { albumInviteInfo } from "@/lib/album-sharing";
import { Button, FileIcon, Mascot } from "@/components/ui";
import { AuthCard, AuthProblem, AuthShell } from "@/components/auth/AuthShell";
import { JoinAlbumForm } from "./JoinAlbumForm";

export const metadata = { title: "Album invite", robots: { index: false } };

const plural = (n: number, one: string) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : `${one}s`}`;

export default async function JoinAlbumPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const info = albumInviteInfo(token);
  if (info.state !== "ok") {
    return (
      <AuthShell>
        <AuthProblem
          mascot={<Mascot pose="confused" size={90} drawKey="album-invite-unknown" />}
          title="This invitation isn’t valid any more"
          action={
            <Button variant="primary" size="lg" href="/signin" className="max-sm:w-full">
              Sign in
            </Button>
          }
          footnote="If you already set up your account, sign in to find the album under Albums."
        >
          <p>It may have been used already, or {info.ownerName} stopped sharing the album. Ask them to share it again.</p>
        </AuthProblem>
        <p className="mt-6 text-center text-caption text-muted">{info.dreyName}</p>
      </AuthShell>
    );
  }
  const what = [info.photos ? plural(info.photos, "photo") : null, info.videos ? plural(info.videos, "video") : null].filter(Boolean).join(" · ") || "No photos yet";
  return (
    <AuthShell width="wide">
      <AuthCard>
        <div className="flex flex-col items-center text-center">
          <Mascot pose="hello" size={90} drawKey="album-invite-hello" />
          <p className="mt-1.5 text-label tracking-[0.06em] text-muted uppercase">{info.dreyName}</p>
          <h1 className="mt-1.5 font-hand text-hand-lg text-balance text-ink">
            {info.ownerName} shared <span className="marker">{info.albumName}</span> with you
          </h1>
        </div>
        <section aria-label="What you’re invited to" className="mt-5 rounded-lg border border-line bg-paper p-4 motion-safe:animate-rise-in">
          <div className="flex items-center gap-3">
            <FileIcon kind="image" />
            <div className="min-w-0 flex-1">
              <p className="ellipsis font-semibold text-ink" title={info.albumName}>
                {info.albumName}
              </p>
              <p className="text-small text-muted">{what}</p>
            </div>
          </div>
          <p className="mt-3 text-body text-ink">
            {info.canAdd ? "You can look at the album and add your own photos and videos." : "You can look at the photos and videos in the album."}
          </p>
        </section>
        <JoinAlbumForm token={token} email={info.email} />
      </AuthCard>
      <p className="mx-auto mt-6 max-w-[440px] text-center text-small text-muted">
        This Drey belongs to {info.ownerName}. You only see this album, nothing else in their storage.
      </p>
    </AuthShell>
  );
}
