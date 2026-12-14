import { RequestUpdatesSeed } from "@/components/access/AccessInbox";
import { unseenAnswers } from "@/lib/access-review";
import { getOwner } from "@/lib/auth";
import { currentUser } from "@/lib/server-session";

export const metadata = { title: "Shared with me" };

export default async function Layout({ children }: { children: React.ReactNode }) {
  const me = await currentUser();
  // The owner's answers come with the page, so they are there before the list and never push it down.
  const updates = me ? { ownerName: getOwner()?.name ?? null, requests: unseenAnswers(me.id) } : null;
  return <RequestUpdatesSeed value={updates}>{children}</RequestUpdatesSeed>;
}
