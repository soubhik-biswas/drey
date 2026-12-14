import { Skeleton } from "@/components/ui";
import { SectionsSkeleton } from "@/components/settings/waiting";
import { SettingsLoading } from "../loading";

const CHECK = { mark: "size-2.5 rounded-full", control: "h-5 w-16 rounded-full" };

export function StatusSkeleton({ label }: { label: string | null }) {
  return (
    <SectionsSkeleton label={label} sections={[{ rows: 4, description: false, ...CHECK }, { rows: 2, ...CHECK }]}>
      <Skeleton className="h-14 rounded-lg" />
    </SectionsSkeleton>
  );
}

export default function Loading() {
  return (
    <SettingsLoading label="Running checks" description>
      <StatusSkeleton label={null} />
    </SettingsLoading>
  );
}
