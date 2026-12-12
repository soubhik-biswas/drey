import { redirect } from "next/navigation";
import { requirePageUser } from "@/lib/server-session";
import { listBuckets } from "@/lib/buckets";
import { folderHref } from "@/client/format";

export const metadata = { title: "Library" };

export default async function LibraryPage() {
  const me = await requirePageUser();
  if (me.role !== "owner") redirect("/shared");
  const first = listBuckets()[0];
  if (!first) redirect("/settings/storage/connect");
  redirect(folderHref(first.name, ""));
}
