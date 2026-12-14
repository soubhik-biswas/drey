import { SectionsSkeleton } from "@/components/settings/waiting";
import { SettingsLoading } from "../loading";

const BUTTON = "h-8 w-24 rounded-[8px]";

export function StorageSkeleton({ label }: { label: string | null }) {
  return <SectionsSkeleton label={label} sections={[{ rows: 2, control: BUTTON }, { rows: 2, control: BUTTON }]} />;
}

export default function Loading() {
  return (
    <SettingsLoading label="Loading storage" description actions={["h-10 w-32 max-md:hidden"]}>
      <StorageSkeleton label={null} />
    </SettingsLoading>
  );
}
