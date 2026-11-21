import { resetInfo, dreyName } from "@/lib/auth";
import { ResetForm } from "./ResetForm";
import { Button, Logo, Mascot } from "@/components/ui";
import { AuthCard, AuthProblem, AuthShell } from "@/components/auth/AuthShell";

export const metadata = { title: "Reset password" };

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = resetInfo(token);
  const name = dreyName();
  return (
    <AuthShell>
      {user ? (
        <AuthCard>
          <div className="flex flex-col items-center text-center">
            <Logo size={56} decorative />
            <p className="mt-3.5 text-label tracking-[0.06em] text-muted uppercase">{name}</p>
            <h1 className="mt-1.5 text-h2 tracking-[-0.01em] text-ink">Set a new password</h1>
            <p className="mt-1 text-body text-muted">
              For <span className="font-semibold text-ink">{user.email}</span>
            </p>
          </div>
          <ResetForm token={token} dreyName={name} />
        </AuthCard>
      ) : (
        <AuthProblem
          mascot={<Mascot pose="confused" size={90} drawKey="reset-ended" />}
          title="This reset link has ended"
          action={
            <Button variant="primary" size="lg" href="/signin" className="max-sm:w-full">
              Sign in
            </Button>
          }
          footnote={name}
        >
          <p>It was already used or is more than 7 days old. Ask the owner for a new one.</p>
        </AuthProblem>
      )}
    </AuthShell>
  );
}
