"use client";

import { useRef } from "react";
import { Avatar, Menu, useMediaQuery } from "@/components/ui";
import { KEYS } from "@/client/shortcuts";
import { ACCOUNT_HREF, roleLabel, type Me } from "./nav";
import { leave } from "./sign-out";
import { openShortcuts } from "./shortcut-store";

export function AccountMenu({ me, size = "lg" }: { me: Me; size?: "md" | "lg" }) {
  const owner = me.role === "owner";
  const keyboard = useMediaQuery("(any-pointer: fine)");
  const button = useRef<HTMLButtonElement>(null);
  return (
    <Menu
      align="end"
      trigger={
        <button
          ref={button}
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
        ...(keyboard ? [{ label: "Keyboard shortcuts", icon: "question" as const, shortcut: KEYS.help, onSelect: () => openShortcuts(button.current) }] : []),
        "separator",
        {
          label: "Sign out",
          icon: "arrow-l",
          onSelect: leave,
        },
      ]}
    />
  );
}
