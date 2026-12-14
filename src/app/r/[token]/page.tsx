import { Suspense } from "react";
import { RequestWaiting } from "./RequestFrame";
import { RequestView } from "./RequestView";

export const metadata = { title: "File request", robots: { index: false } };

export default async function RequestPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <Suspense
      fallback={<RequestWaiting />}
    >
      <RequestView token={token} />
    </Suspense>
  );
}
