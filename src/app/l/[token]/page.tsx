import { Suspense } from "react";
import { LinkView } from "./LinkView";

export const metadata = { title: "Shared link", robots: { index: false } };

export default async function LinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <LinkView token={token} />
    </Suspense>
  );
}
