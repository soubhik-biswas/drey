"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, SectionTitle, TabLinks, cn, type IconName } from "@/components/ui";

type NavItem = { href: string; label: string; icon: IconName; page?: boolean };

const ITEMS: NavItem[] = [
  { href: "/settings", label: "General", icon: "settings", page: true },
  { href: "/settings#sign-in", label: "Sign-in methods", icon: "passkey" },
  { href: "/settings#two-step", label: "Two-step policy", icon: "shield-check" },
  { href: "/settings#email", label: "Email", icon: "mail" },
  { href: "/settings#tokens", label: "Access tokens", icon: "token" },
  { href: "/settings/storage", label: "Storage", icon: "drive", page: true },
  { href: "/people#groups", label: "Groups", icon: "group" },
  { href: "/settings/addons", label: "Add-ons", icon: "sparkle", page: true },
  { href: "/settings/protection", label: "Protection", icon: "shield-check", page: true },
  { href: "/settings/protection#guests", label: "Guest limits", icon: "pause-shield" },
  { href: "/settings/safety", label: "Safety net", icon: "restore", page: true },
  { href: "/settings/safety#pending-moves", label: "Pending moves", icon: "hourglass" },
  { href: "/settings/webhooks", label: "Webhooks", icon: "webhook", page: true },
  { href: "/settings/status", label: "Status", icon: "health", page: true },
  { href: "/settings/about", label: "About and update", icon: "update", page: true },
  { href: "/account", label: "Your account", icon: "user", page: true },
];

function isActive(path: string, item: NavItem) {
  if (!item.page) return false;
  if (item.href === "/settings") return path === "/settings";
  return path === item.href || path.startsWith(item.href + "/");
}

export function SettingsNav() {
  const path = usePathname();
  return (
    <>
      <nav aria-label="Settings" className="sticky top-[calc(var(--topbar-height)+24px)] hidden flex-col gap-px self-start lg:flex">
        <SectionTitle className="mx-3 mb-2">Settings</SectionTitle>
        {ITEMS.map((item) => {
          const active = isActive(path, item);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-9 items-center gap-3 pointer-coarse:h-11 rounded-md px-3 font-medium text-muted no-underline transition-colors duration-(--duration-quick) ease-drey hover:bg-sunken hover:text-ink",
                active && "bg-surface font-semibold text-ink shadow-xs hover:bg-surface",
              )}
            >
              <Icon name={item.icon} size={18} />
              <span className="ellipsis">{item.label}</span>
            </Link>
          );
        })}
      </nav>
      <TabLinks
        aria-label="Settings"
        className="mb-5 lg:hidden"
        items={ITEMS.filter((i) => i.page).map((i) => ({ href: i.href, label: i.label, icon: i.icon, active: isActive(path, i) }))}
      />
    </>
  );
}

export function SettingsFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="lg:grid lg:grid-cols-[216px_minmax(0,1fr)] lg:gap-8">
      <SettingsNav />
      <div className="max-w-[880px] min-w-0">{children}</div>
    </div>
  );
}
