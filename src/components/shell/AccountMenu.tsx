"use client";

import { Avatar, Menu, toast } from "@/components/ui";
import { errorText } from "@/client/api";
import { ACCOUNT_HREF, roleLabel, signOut, type Me } from "./nav";

export function AccountMenu({ me, size = "lg" }: { me: Me; size?: "md" | "lg" }) {
  const owner = me.role === "owner";
  return (
    <Menu
      align="end"
      trigger={
        <button
          type="button"
          aria-label={`Account: ${me.name}`}
          className="hit-area inline-flex shrink-0 items-center justify-center rounded-full border-0 bg-transparent p-0.5 transition-[background-color] duration-(--duration-quick) ease-drey hover:bg-sunken"
        >
          <Avatar name={me.name} seed={me.email} size={size} decorative />
        </button>
      }
      items={[
        { heading: `${me.name} · ${roleLabel(me.role)}` },
        { label: "Your account", icon: "user", href: ACCOUNT_HREF },
        ...(owner ? [{ label: "Settings", icon: "settings" as const, href: "/settings" }] : []),
        "separator",
        {
          label: "Sign out",
          icon: "arrow-l",
          onSelect: () => {
            signOut().catch((e) => toast.error("Couldn’t sign out", { description: errorText(e) }));
          },
        },
      ]}
    />
  );
}
