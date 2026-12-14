import { redirect } from "next/navigation";
import { getOwner } from "@/lib/auth";
import { getMeta } from "@/lib/db";
import { listBuckets } from "@/lib/buckets";
import { providerOf } from "@/lib/r2";
import { currentUser } from "@/lib/server-session";
import { SetupWizard } from "./SetupWizard";

export const metadata = { title: "Setup" };

export default async function SetupPage() {
  const owner = getOwner();
  const user = await currentUser();
  if (owner && !user) redirect("/signin");
  if (user && user.role !== "owner") redirect("/shared");
  const buckets = listBuckets();
  if (owner && getMeta("setup_done") === "1" && buckets.length) redirect("/library");
  const first = buckets[0];
  return <SetupWizard hasOwner={!!owner} bucket={first ? { id: first.id, name: first.name, region: first.region, auth: first.auth, provider: providerOf(first.endpoint), endpoint: first.endpoint } : null} />;
}
