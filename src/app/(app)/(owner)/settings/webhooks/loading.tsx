import { TableSkeleton } from "@/components/ui";
import { SettingsLoading } from "../loading";

const GRID = "grid grid-cols-[minmax(0,1fr)_240px_170px_120px] items-center gap-3 px-4 max-md:grid-cols-[minmax(0,1fr)_auto]";

export function WebhooksSkeleton({ label }: { label: string | null }) {
  return (
    <TableSkeleton
      label={label}
      rows={3}
      grid={GRID}
      columns={[{}, { className: "max-md:hidden" }, { kind: "badge", className: "max-md:hidden" }, { kind: "action" }]}
    />
  );
}

export default function Loading() {
  return (
    <SettingsLoading label="Loading webhooks" description actions={["h-10 w-36 max-md:hidden"]}>
      <WebhooksSkeleton label={null} />
    </SettingsLoading>
  );
}
