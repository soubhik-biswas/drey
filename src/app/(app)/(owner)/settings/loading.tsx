import { FormSkeleton, LoadingRegion, PageHeaderSkeleton, TableSkeleton, cardClass, Skeleton } from "@/components/ui";
import { SectionSkeleton } from "@/components/settings/waiting";

export type SettingsShape = "general" | "sign-in" | "two-step" | "email" | "tokens";

const DOT = "size-2.5 rounded-full";
const WORD = "h-3 w-14";
export const TOKEN_GRID = "grid grid-cols-[minmax(0,1fr)_220px_170px_96px] items-center gap-3 px-4 max-md:grid-cols-[minmax(0,1fr)_96px]";

// One shape for each settings section, used while the route loads and again while the section reads its settings.
export function SettingsBodySkeleton({ section, label }: { section: SettingsShape; label: string | null }) {
  return (
    <LoadingRegion label={label} className="flex flex-col gap-4">
      {section === "general" && (
        <>
          <FormSkeleton label={null} fields={3} />
          <SectionSkeleton padding="lg" rows={4} mark={DOT} control={WORD} />
        </>
      )}
      {section === "sign-in" && <SectionSkeleton padding="lg" rows={4} />}
      {section === "two-step" && <SectionSkeleton padding="lg" rows={3} control={null} mark="size-[18px] rounded-full" />}
      {section === "email" && <FormSkeleton label={null} fields={5} />}
      {section === "tokens" && (
        <div className={cardClass({ padding: "lg" })}>
          <Skeleton className="h-4 w-40" />
          <Skeleton className="mt-2.5 mb-4 h-3 w-72 max-w-full" />
          <TableSkeleton label={null} rows={3} grid={TOKEN_GRID} columns={[{ lines: 2 }, { className: "max-md:hidden" }, { className: "max-md:hidden" }, { kind: "action" }]} />
        </div>
      )}
    </LoadingRegion>
  );
}

// These sit inside the settings layout, so the settings list stays and only the section waits.
export function SettingsLoading({ label, description, actions, children }: { label: string; description?: boolean; actions?: string[]; children: React.ReactNode }) {
  return (
    <LoadingRegion label={label}>
      <PageHeaderSkeleton title="w-48" description={description} actions={actions} />
      {children}
    </LoadingRegion>
  );
}

export function SettingsSectionLoading({ section, label = "Loading settings", description }: { section: SettingsShape; label?: string; description?: boolean }) {
  return (
    <SettingsLoading label={label} description={description}>
      <SettingsBodySkeleton section={section} label={null} />
    </SettingsLoading>
  );
}

export default function Loading() {
  return <SettingsSectionLoading section="general" description />;
}
