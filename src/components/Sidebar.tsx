"use client";

import Link from "next/link";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { api } from "@/client/api";
import { folderHref } from "@/client/format";

type Props = {
  dreyName: string;
  me: { name: string; role: "owner" | "guest"; email: string };
  buckets: { id: number; name: string; reachable: boolean; bytes: number }[];
  endingSoon: number;
};

export function Sidebar({ dreyName, me, buckets, endingSoon }: Props) {
  const path = usePathname();
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && !location.pathname.startsWith("/search")) {
        e.preventDefault();
        router.push("/search");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);
  const isOwner = me.role === "owner";
  const item = (href: string, label: React.ReactNode, active = path === href || path.startsWith(href + "/")) => (
    <Link href={href} aria-current={active ? "page" : undefined} style={{ fontWeight: active ? 700 : 400 }}>
      {label}
    </Link>
  );
  return (
    <nav aria-label="Drive">
      <strong>
        Drey <span className="muted">{dreyName}</span>
      </strong>
      {isOwner ? item("/library", "Library", path === "/library" || path.startsWith("/b/")) : item("/shared", "Shared with you")}
      {item("/photos", "Photos")}
      {isOwner && item("/shares", <>Shares{endingSoon ? <span className="warn"> · {endingSoon} ending</span> : null}</>)}
      {item("/search", <>Search <span className="muted mono">⌘K</span></>)}
      {isOwner && item("/deleted", "Recently deleted")}
      {item("/backup", "Phone backup")}
      {isOwner && (
        <>
          <p className="muted mono" style={{ margin: "12px 0 0" }}>
            BUCKETS
          </p>
          {buckets.map((b) => (
            <Link key={b.id} href={folderHref(b.name, "")} className="mono">
              {b.reachable ? "●" : "○"} {b.name}
            </Link>
          ))}
          {item("/settings/storage/connect", "+ Connect a bucket")}
          <p className="muted mono" style={{ margin: "12px 0 0" }}>
            OWNER
          </p>
          {item("/people", "People")}
          {item("/activity", "Activity")}
          {item("/settings", "Settings", path === "/settings" || (path.startsWith("/settings/") && !path.startsWith("/settings/storage/connect")))}
        </>
      )}
      <div style={{ flex: 1 }} />
      <div className="stack" style={{ borderTop: "1px solid #8884", paddingTop: 8, gap: 2 }}>
        <span>{me.name}</span>
        <span className="muted">{isOwner ? "Owner" : "Guest"}</span>
        {item("/account", "Your account")}
        <button
          type="button"
          onClick={async () => {
            await api("/auth/signout", { body: {} });
            location.href = "/signin";
          }}
        >
          Sign out
        </button>
      </div>
    </nav>
  );
}
