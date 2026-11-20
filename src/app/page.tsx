import { redirect } from "next/navigation";
import { getOwner } from "@/lib/auth";
import { getMeta } from "@/lib/db";
import { currentUser } from "@/lib/server-session";
import { listBuckets } from "@/lib/buckets";

export default async function Home() {
  if (!getOwner()) redirect("/setup");
  const user = await currentUser();
  if (!user) redirect("/signin");
  if (user.role === "guest") redirect("/shared");
  if (getMeta("setup_done") !== "1" || listBuckets().length === 0) redirect("/setup");
  redirect("/library");
}
