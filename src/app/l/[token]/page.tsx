import { Suspense } from "react";
import { Spinner } from "@/components/ui";
import { LinkView } from "./LinkView";

export const metadata = { title: "Shared link", robots: { index: false } };

export default async function LinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <Suspense
      fallback={
        <main className="grid min-h-dvh place-items-center">
          <Spinner size={24} label="Opening the link" />
        </main>
      }
    >
      <LinkView token={token} />
    </Suspense>
  );
}
