import { Icon, StatusDot, cn, type DotTone, type IconName } from "@/components/ui";

export function SettingRow({ title, description, children, className }: { title: React.ReactNode; description?: React.ReactNode; children?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line py-3.5 first:border-t-0", className)}>
      <div className="min-w-0 flex-1 basis-56">
        <p className="font-semibold text-ink">{title}</p>
        {description && <p className="text-small text-muted">{description}</p>}
      </div>
      {children}
    </div>
  );
}

export function SwitchRows({ children }: { children: React.ReactNode }) {
  return <div className="[&>*]:border-t [&>*]:border-line [&>*]:py-3.5 [&>*:first-child]:border-t-0">{children}</div>;
}

export function CheckRow({ tone, state, title, note, children }: { tone: DotTone; state: string; title: React.ReactNode; note?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line py-3 first:border-t-0">
      <StatusDot tone={tone} srLabel={state} className="mt-0.5 self-start pt-1" />
      <div className="min-w-0 flex-1 basis-48">
        <p className="font-semibold text-ink">{title}</p>
        {note && <p className="text-small text-muted">{note}</p>}
      </div>
      {children}
    </li>
  );
}

export function TileIcon({ icon, tone = "muted" }: { icon: IconName; tone?: "muted" | "link" }) {
  return (
    <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-[9px]", tone === "link" ? "bg-selected text-link" : "bg-sunken text-muted")}>
      <Icon name={icon} size={18} />
    </span>
  );
}

export function Stat({ label, value, className }: { label: string; value: React.ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-caption text-muted">{label}</dt>
      <dd className="text-h3 text-ink tnum">{value}</dd>
    </div>
  );
}
