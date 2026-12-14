import { SectionsSkeleton } from "@/components/settings/waiting";
import { SettingsLoading } from "../loading";

const ADDON = { rows: 1, lines: 1, mark: "size-9 rounded-[9px]" };

export function AddonsSkeleton({ label }: { label: string | null }) {
  return <SectionsSkeleton label={label} className="grid items-start gap-4 md:grid-cols-2" sections={[ADDON, ADDON]} />;
}

export default function Loading() {
  return (
    <SettingsLoading label="Loading add-ons" description>
      <AddonsSkeleton label={null} />
    </SettingsLoading>
  );
}
