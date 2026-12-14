"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { api, apiUrl, errorText } from "@/client/api";
import { fileHref, folderHref } from "@/client/format";
import { paletteIn } from "@/client/motion";
import { KEYS } from "@/client/shortcuts";
import { PathTail } from "@/components/admin/PathText";
import { Button, FileIcon, Icon, Kbd, Spinner, cn, fileKind, iconButtonClass, type IconName } from "@/components/ui";
import { useSingleDialog } from "@/components/ui/dialog-stack";
import { ACCOUNT_HREF, CONNECT_HREF, navItems, otherPages, type Role } from "./nav";
import { setPaletteOpen, togglePalette, usePaletteOpen, useShortcutLabel } from "./palette-store";

type Hit = {
  bucketId: number;
  bucketName: string;
  key: string;
  name: string;
  folder: boolean;
  thumb?: boolean;
  page?: number | null;
  match: "name" | "content";
};

type Command = {
  id: string;
  section: string;
  label: string;
  hint?: string;
  icon?: IconName;
  file?: { name: string; folder: boolean; thumb?: string };
  href: string;
};

export function CommandPalette({ role, storage }: { role: Role; storage: { id: number; name: string }[] }) {
  const open = usePaletteOpen();
  const router = useRouter();
  const path = usePathname();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [active, setActive] = useState(0);
  const popup = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const mac = useShortcutLabel().startsWith("⌘");

  const close = () => {
    setPaletteOpen(false);
    setQ("");
    setHits(null);
    setError("");
    setActive(0);
  };
  useSingleDialog(open, close);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === KEYS.palette && !location.pathname.startsWith("/search")) {
        e.preventDefault();
        togglePalette();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    setPaletteOpen(false);
    setQ("");
  }, [path]);

  useEffect(() => {
    const term = q.trim();
    if (!term) {
      setHits(null);
      setLoading(false);
      setError("");
      return;
    }
    let live = true;
    setLoading(true);
    const t = setTimeout(() => {
      api<{ hits: Hit[] }>(`/search?${new URLSearchParams({ q: term })}`).then(
        (r) => {
          if (!live) return;
          setHits(r.hits);
          setError("");
          setLoading(false);
        },
        (e) => {
          if (!live) return;
          setError(errorText(e));
          setLoading(false);
        },
      );
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, attempt]);

  const commands = useMemo(() => {
    const term = q.trim().toLowerCase();
    const pages: Command[] = [
      ...[...navItems(role), ...otherPages(role)].map((n) => ({ id: `go:${n.href}`, section: "Go to", label: n.label, icon: n.icon, href: n.href })),
      { id: "go:account", section: "Go to", label: "Your account", icon: "user" as IconName, href: ACCOUNT_HREF },
      { id: "go:two-step", section: "Go to", label: "Two-step sign-in", icon: "shield-check" as IconName, href: `${ACCOUNT_HREF}#two-step` },
      { id: "go:notification-settings", section: "Go to", label: "Notification settings", icon: "bell" as IconName, href: `${ACCOUNT_HREF}#notifications` },
      { id: "go:photo-search", section: "Go to", label: "Search photos", icon: "image" as IconName, href: "/photos/search" },
      { id: "go:new-album", section: "Go to", label: "New album", hint: "Albums", icon: "plus" as IconName, href: "/albums?new=1" },
      ...(role === "owner"
        ? [
            ...storage.map((s) => ({ id: `storage:${s.id}`, section: "Go to", label: s.name, hint: "Storage", icon: "drive" as IconName, href: folderHref(s.name, "") })),
            { id: "go:connect", section: "Go to", label: "Connect storage", icon: "plus" as IconName, href: CONNECT_HREF },
            { id: "go:two-step-policy", section: "Go to", label: "Two-step policy", icon: "shield-check" as IconName, href: "/settings/two-step" },
            { id: "go:sign-in-methods", section: "Go to", label: "Sign-in methods", hint: "Settings", icon: "passkey" as IconName, href: "/settings/sign-in" },
            { id: "go:email-sign-in", section: "Go to", label: "Email sign-in links", hint: "Settings", icon: "mail" as IconName, href: "/settings/sign-in" },
            { id: "go:access-requests", section: "Go to", label: "Access requests", hint: "Access", icon: "hand" as IconName, href: "/access/requests" },
            { id: "go:reports", section: "Go to", label: "Reports", hint: "Access", icon: "flag" as IconName, href: "/access/reports" },
            { id: "go:blocked", section: "Go to", label: "Blocked addresses", hint: "Access", icon: "shield-check" as IconName, href: "/access/reports#blocked" },
            { id: "go:look-alikes", section: "Go to", label: "Look-alike photos", hint: "Clean up", icon: "photos" as IconName, href: "/cleanup?view=alike" },
            { id: "go:blurry", section: "Go to", label: "Blurry photos", hint: "Clean up", icon: "eye-off" as IconName, href: "/cleanup?view=blurry" },
            { id: "go:screenshots", section: "Go to", label: "Screenshots", hint: "Clean up", icon: "phone" as IconName, href: "/cleanup?view=screens" },
            { id: "go:big-videos", section: "Go to", label: "Big videos", hint: "Clean up", icon: "video" as IconName, href: "/cleanup?view=videos" },
            { id: "go:notification-folders", section: "Go to", label: "Notification settings for a folder", hint: "Notifications", icon: "bell-off" as IconName, href: `${ACCOUNT_HREF}#notification-folders` },
            { id: "go:groups", section: "Go to", label: "Groups", icon: "group" as IconName, href: "/people#groups" },
            { id: "go:webhooks", section: "Go to", label: "Webhooks", icon: "webhook" as IconName, href: "/settings/webhooks" },
            { id: "go:guards", section: "Go to", label: "Budget and cost guards", hint: "Storage", icon: "pause-shield" as IconName, href: "/settings/protection" },
            { id: "go:waiting", section: "Go to", label: "Waiting for your OK", hint: "Storage", icon: "pause-shield" as IconName, href: "/settings/protection#waiting" },
            { id: "go:move-requests", section: "Go to", label: "Storage moves waiting for your OK", hint: "Pending moves", icon: "hourglass" as IconName, href: "/moves#waiting" },
            { id: "go:currency", section: "Go to", label: "Change currency", hint: "Cost", icon: "coin" as IconName, href: "/cost#currency" },
            { id: "go:prices", section: "Go to", label: "Prices by region", hint: "Cost", icon: "globe" as IconName, href: "/cost#prices" },
            { id: "go:status", section: "Go to", label: "Status", icon: "health" as IconName, href: "/settings/status" },
            { id: "go:about", section: "Go to", label: "About and update", icon: "update" as IconName, href: "/settings/about" },
            { id: "go:update", section: "Go to", label: "Update Drey", hint: "About and update", icon: "update" as IconName, href: "/settings/about" },
            { id: "go:vault-kit", section: "Go to", label: "Open a vault file with the recovery kit", hint: "Vault", icon: "key-lock" as IconName, href: "/vault#recovery-kit" },
          ]
        : []),
    ].filter((c) => !term || c.label.toLowerCase().includes(term));
    if (!term) return pages;
    const parent = (h: Hit) => {
      const rest = h.key.slice(0, h.key.length - h.name.length - (h.folder ? 1 : 0)).replace(/\/$/, "");
      return rest ? `${h.bucketName}/${rest}` : h.bucketName;
    };
    const href = (h: Hit) => (h.folder ? folderHref(h.bucketName, h.key) : fileHref(h.bucketName, h.key));
    const names: Command[] = (hits ?? [])
      .filter((h) => h.match === "name")
      .slice(0, 6)
      .map((h) => ({
        id: `n:${h.bucketId}:${h.key}`,
        section: "Files",
        label: h.name,
        hint: parent(h),
        file: { name: h.name, folder: h.folder, thumb: h.thumb && !h.folder ? apiUrl("/thumb", { bucket: h.bucketId, key: h.key }) : undefined },
        href: href(h),
      }));
    const inside: Command[] = (hits ?? [])
      .filter((h) => h.match === "content")
      .slice(0, 3)
      .map((h) => ({
        id: `c:${h.bucketId}:${h.key}`,
        section: "Inside files",
        label: h.name,
        hint: h.page ? `Page ${h.page}` : parent(h),
        file: { name: h.name, folder: false },
        href: href(h),
      }));
    const all: Command = { id: "all", section: "Search", label: `See all results for “${q.trim()}”`, icon: "search", href: `/search?q=${encodeURIComponent(q.trim())}` };
    return [...names, ...inside, ...pages, all];
  }, [q, hits, role, storage]);

  useEffect(() => {
    setActive(0);
  }, [commands.length, q]);

  useEffect(() => {
    if (!open) return;
    let tl: ReturnType<typeof paletteIn> | undefined;
    const frame = requestAnimationFrame(() => {
      if (popup.current) tl = paletteIn(popup.current, list.current?.querySelectorAll("[role=option]"));
    });
    return () => {
      cancelAnimationFrame(frame);
      tl?.kill();
    };
  }, [open]);

  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const run = (c: Command | undefined, newTab = false) => {
    if (!c) return;
    if (newTab) {
      window.open(c.href, "_blank", "noopener");
      return;
    }
    close();
    router.push(c.href);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => (commands.length ? (a + 1) % commands.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (commands.length ? (a - 1 + commands.length) % commands.length : 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      run(commands[active], e.metaKey || e.ctrlKey);
    }
  };

  const term = q.trim();
  const nothing = !!term && hits !== null && !loading && !error && commands.length === 1;
  const optionId = (i: number) => `${listId}-o${i}`;
  let lastSection = "";

  return (
    <BaseDialog.Root open={open} onOpenChange={(o) => (o ? setPaletteOpen(true) : close())}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="fixed inset-0 z-40 bg-scrim transition-opacity duration-(--duration-quick) ease-drey data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 data-[ending-style]:duration-(--duration-instant) data-[ending-style]:ease-exit" />
        <BaseDialog.Popup
          ref={popup}
          initialFocus={input}
          className="fixed top-[90px] left-1/2 z-40 flex max-h-[calc(100dvh-120px)] w-[620px] max-w-[calc(100vw-32px)] -translate-x-1/2 flex-col overflow-hidden rounded-xl border border-line bg-surface text-ink shadow-xl outline-none max-sm:top-[calc(8px+var(--safe-top))] max-sm:max-h-[calc(100dvh-16px-var(--safe-top))] max-sm:max-w-[calc(100vw-16px)]"
        >
          <BaseDialog.Title className="sr-only">Search and go to</BaseDialog.Title>
          <div className="flex items-center gap-3 border-b border-line px-[18px] py-4 max-sm:px-4 max-sm:py-3">
            <Icon name="search" size={18} className="text-muted" />
            <input
              ref={input}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Search files or go to a page"
              aria-label="Search files or go to a page"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={commands.length ? optionId(active) : undefined}
              className="h-7 min-w-0 flex-1 rounded-none border-0 bg-transparent p-0 text-body-lg text-ink shadow-none outline-none placeholder:text-muted focus-visible:shadow-none"
            />
            {loading && <Spinner size={16} label="Searching" className="text-muted" />}
            <Kbd className="max-sm:hidden">esc</Kbd>
            <BaseDialog.Close aria-label="Close" className={iconButtonClass({ dense: true, className: "sm:hidden" })}>
              <Icon name="close" size={16} />
            </BaseDialog.Close>
          </div>
          {error && (
            <div role="alert" className="flex items-center gap-3 border-b border-line bg-bad-tint px-[18px] py-3 text-small text-bad">
              <Icon name="error" size={16} />
              <span className="min-w-0 flex-1">Couldn’t search right now. {error}</span>
              <Button size="sm" type="button" onClick={() => setAttempt((n) => n + 1)}>
                Try again
              </Button>
            </div>
          )}
          <div ref={list} id={listId} role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto p-2">
            {nothing && <p className="px-2.5 pt-2 pb-1 text-small text-muted">No file or folder names match “{term}”.</p>}
            {commands.map((c, i) => {
              const heading = c.section !== lastSection ? c.section : null;
              lastSection = c.section;
              return (
                <div key={c.id} role="presentation">
                  {heading && (
                    <p role="presentation" className={cn("mx-2.5 mb-1.5 text-label tracking-[0.06em] text-muted uppercase", i === 0 ? "mt-1.5" : "mt-2.5")}>
                      {heading}
                    </p>
                  )}
                  <div
                    id={optionId(i)}
                    data-index={i}
                    role="option"
                    aria-selected={i === active}
                    onMouseMove={() => setActive(i)}
                    onClick={(e) => run(c, e.metaKey || e.ctrlKey)}
                    className={cn(
                      "flex min-h-9 cursor-pointer items-center gap-2.5 rounded-sm px-2.5 py-1 text-body text-ink pointer-coarse:min-h-11",
                      i === active && "bg-sunken",
                    )}
                  >
                    {c.file?.thumb ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={c.file.thumb} alt="" loading="lazy" className="size-8 shrink-0 rounded-[7px] bg-sunken object-cover" />
                    ) : c.file ? (
                      <FileIcon kind={fileKind(c.file.folder ? c.file.name + "/" : c.file.name)} size="sm" />
                    ) : (
                      <Icon name={c.icon ?? "chev-r"} size={18} className="text-muted" />
                    )}
                    <span className="min-w-0 flex-1 ellipsis">{c.label}</span>
                    {c.hint && (c.file ? <PathTail path={c.hint} className="max-w-[45%] shrink-0 pl-3 text-right text-caption font-normal text-muted" /> : <span className="max-w-[45%] shrink-0 ellipsis pl-3 text-caption font-normal text-muted">{c.hint}</span>)}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex items-center gap-2 border-t border-line px-4 py-2.5 text-caption font-normal text-muted max-sm:hidden" aria-hidden="true">
            <Kbd>↑↓</Kbd>
            <span className="mr-2">move</span>
            <Kbd>↵</Kbd>
            <span className="mr-2">open</span>
            <Kbd>{mac ? "⌘↵" : "Ctrl ↵"}</Kbd>
            <span>open in new tab</span>
          </div>
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
