import { listRequests, publicRequest } from "@/lib/file-requests";
import { pageOrigin, requirePageOwner } from "@/lib/server-session";
import { listShares, publicShare } from "@/lib/shares";
import { SharesView } from "./SharesView";

export default async function SharesPage() {
  await requirePageOwner();
  const origin = await pageOrigin();
  // Both lists come with the page, so the tabs have their counts and nothing arrives late to push the table down.
  const shares = listShares({ includeEnded: true }).map((s) => publicShare(s, origin));
  const requests = listRequests().map((r) => publicRequest(r, origin));
  return <SharesView initialShares={shares} initialRequests={requests} />;
}
