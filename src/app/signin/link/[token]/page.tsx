import { dreyName } from "@/lib/auth";
import { emailLinkInfo } from "@/lib/email-link";
import { getSettings } from "@/lib/settings";
import { Button, Logo, Mascot } from "@/components/ui";
import { AuthCard, AuthProblem, AuthShell } from "@/components/auth/AuthShell";
import { LinkContinue } from "./LinkContinue";

export const metadata = { title: "Sign in", referrer: "no-referrer" };

export default async function EmailLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const info = emailLinkInfo(token);
  const name = dreyName();
  return (
    <AuthShell>
      {!info ? (
        <AuthProblem
          mascot={<Mascot pose="confused" size={90} drawKey="email-link-ended" />}
          title="This sign-in link has ended"
          action={
            <Button variant="primary" size="lg" href="/signin" className="max-sm:w-full">
              Get a new link
            </Button>
          }
          footnote={name}
        >
          <p>It was already used, a newer one was sent, or it's more than 15 minutes old.</p>
        </AuthProblem>
      ) : info.passkeyRequired ? (
        <AuthProblem
          mascot={<Mascot pose="locked" size={90} drawKey="email-link-passkey" />}
          title="Use your passkey for this account"
          action={
            <Button variant="primary" size="lg" icon="passkey" href="/signin" className="max-sm:w-full">
              Sign in with passkey
            </Button>
          }
          footnote={name}
        >
          <p>The owner asks this account to sign in with its passkey, so an email link can't sign it in.</p>
        </AuthProblem>
      ) : (
        <AuthCard>
          <div className="flex flex-col items-center text-center">
            <Logo size={56} decorative />
            <p className="mt-3.5 text-label tracking-[0.06em] text-muted uppercase">{name}</p>
            <h1 className="mt-1.5 text-h2 tracking-[-0.01em] text-ink">Sign in as {info.user.name}</h1>
            <p className="mt-1 text-body text-muted">
              <span className="font-semibold break-all text-ink">{info.user.email}</span>
            </p>
          </div>
          <LinkContinue token={token} dreyName={name} expiresAt={info.expiresAt} timeZone={getSettings().timeZone} />
        </AuthCard>
      )}
    </AuthShell>
  );
}
