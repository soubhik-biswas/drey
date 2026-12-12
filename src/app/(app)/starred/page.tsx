import { requirePageUser } from "@/lib/server-session";
import { StarredPage } from "@/components/starred/StarredPage";

export const metadata = { title: "Starred" };

export default async function Starred() {
  const me = await requirePageUser();
  return <StarredPage role={me.role} />;
}
