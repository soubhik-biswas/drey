import { Suspense } from "react";
import { Spinner } from "@/components/ui";
import { RequestView } from "./RequestView";

export const metadata = { title: "File request", robots: { index: false } };

export default async function RequestPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <Suspense
      fallback={
        <main className="grid min-h-dvh place-items-center">
          <Spinner size={24} label="Opening the request" />
        </main>
      }
    >
      <RequestView token={token} />
    </Suspense>
  );
}
