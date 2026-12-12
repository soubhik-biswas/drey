import { Button, PageHeader } from "@/components/ui";
import { PendingMoves } from "@/components/storage/PendingMoves";

export const metadata = { title: "Pending moves" };

export default function MovesPage() {
  return (
    <div className="mx-auto w-full max-w-[880px]">
      <PageHeader
        title="Pending moves"
        description="What’s waiting for your OK, what your storage is moving to Archive or Deep freeze, and what’s on its way back."
        actions={
          <Button href="/settings/protection#guards" icon="pause-shield">
            Cost guards
          </Button>
        }
      />
      <PendingMoves bare />
    </div>
  );
}
