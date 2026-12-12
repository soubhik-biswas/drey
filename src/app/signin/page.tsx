import { redirect } from "next/navigation";
import { anyPasskey, dreyName, getOwner } from "@/lib/auth";
import { currentUser } from "@/lib/server-session";
import { publicUrl } from "@/lib/config";
import { safeNext } from "@/client/redirect";
import { emailLinksAvailable } from "@/lib/email-link";
import { hosting } from "@/lib/hosting";
import { mailEnabled } from "@/lib/mail";
import { resetPasswordHelp } from "@/client/hosting-help";
import { SignInForm } from "./SignInForm";

export const metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  if (!getOwner()) redirect("/setup");
  const next = safeNext((await searchParams).next);
  if (await currentUser()) redirect(next);
  const host = (() => {
    try {
      return new URL(publicUrl()).host;
    } catch {
      return "";
    }
  })();
  return <SignInForm dreyName={dreyName()} host={host} next={next} emailLinks={emailLinksAvailable()} passkeys={anyPasskey()} mail={mailEnabled()} ownerReset={resetPasswordHelp(hosting())} />;
}
