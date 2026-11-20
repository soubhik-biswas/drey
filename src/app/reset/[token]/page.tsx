import { resetInfo, dreyName } from "@/lib/auth";
import { ResetForm } from "./ResetForm";

export const metadata = { title: "Reset password" };

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = resetInfo(token);
  return (
    <main style={{ maxWidth: 420, margin: "40px auto", padding: 16 }} className="stack">
      <p className="muted">{dreyName()}</p>
      {user ? (
        <>
          <h1>Set a new password</h1>
          <p>For {user.email}</p>
          <ResetForm token={token} />
        </>
      ) : (
        <>
          <h1>This reset link has ended</h1>
          <p>It was already used or is more than 7 days old. Ask the owner for a new one.</p>
          <a href="/signin">Sign in</a>
        </>
      )}
    </main>
  );
}
