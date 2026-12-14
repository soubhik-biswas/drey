import { SectionsSkeleton } from "@/components/settings/waiting";
import { SettingsLoading } from "../loading";

const FIELD = "h-10 w-32 rounded-md";

export function ProtectionSkeleton({ label }: { label: string | null }) {
  return (
    <SectionsSkeleton
      label={label}
      sections={[
        { rows: 1, control: FIELD },
        { rows: 3, description: false },
        { rows: 2, control: FIELD },
        { rows: 1, control: FIELD },
      ]}
    />
  );
}

export default function Loading() {
  return (
    <SettingsLoading label="Loading protection settings" description actions={["size-10"]}>
      <ProtectionSkeleton label={null} />
    </SettingsLoading>
  );
}
