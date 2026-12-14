import { Suspense } from "react";
import { LinkView } from "./LinkView";
import { LinkWaiting } from "./LinkWaiting";

export const metadata = { title: "Shared link", robots: { index: false } };

export default async function LinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <Suspense
      fallback={<LinkWaiting />}
    >
      <LinkView token={token} />
    </Suspense>
  );
}
