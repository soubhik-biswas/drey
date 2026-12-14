import { SectionsSkeleton } from "@/components/settings/waiting";
import { SettingsLoading } from "../loading";

const BUTTON = "h-8 w-24 rounded-[8px]";

export function SafetySkeleton({ label }: { label: string | null }) {
  return <SectionsSkeleton label={label} sections={[{ rows: 4, control: BUTTON }, { rows: 3, control: null, description: false }, { rows: 1, control: BUTTON }]} />;
}

export default function Loading() {
  return (
    <SettingsLoading label="Loading backups" description>
      <SafetySkeleton label={null} />
    </SettingsLoading>
  );
}
