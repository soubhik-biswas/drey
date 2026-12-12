import { notFound } from "next/navigation";
import { flag } from "@/lib/flags";
import { currentUser } from "@/lib/server-session";
import { OrganiseApp } from "@/components/organise/OrganiseApp";

export const metadata = { title: "Smart Organise", description: "Tidy any folder in seconds, in your browser. Nothing leaves your computer, and one click puts it all back." };

export default async function OrganisePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!flag("organise")) notFound();
  const sp = await searchParams;
  const user = await currentUser();
  const bucket = Number(sp.bucket);
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const cloud = flag("organise.cloud") && user && Number.isInteger(bucket) && bucket > 0 ? { bucket, prefix: one(sp.prefix), name: one(sp.name) } : null;
  return <OrganiseApp signedIn={!!user} cloud={cloud} />;
}
