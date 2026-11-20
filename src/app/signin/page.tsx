import { redirect } from "next/navigation";
import { dreyName, getOwner } from "@/lib/auth";
import { currentUser } from "@/lib/server-session";
import { publicUrl } from "@/lib/config";
import { SignInForm } from "./SignInForm";

export const metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (!getOwner()) redirect("/setup");
  const { next } = await searchParams;
  if (await currentUser()) redirect(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
  const host = (() => {
    try {
      return new URL(publicUrl()).host;
    } catch {
      return "";
    }
  })();
  return <SignInForm dreyName={dreyName()} host={host} next={next} />;
}
