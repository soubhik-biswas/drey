"use client";

import { Fragment, useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { CLICK, abilities, asksForShortcuts, isApple, keyCap, shortcutGroups, spokenKeys, type Combo } from "@/client/shortcuts";
import { Dialog, DialogClose, Kbd } from "@/components/ui";
import type { Role } from "./nav";
import { openShortcuts, setShortcutsOpen, shortcutsOpen, takeReturnFocus, useSaidAbilities, useShortcutsOpen } from "./shortcut-store";

const OTHER_LAYER = "[role='dialog'], [role='alertdialog'], [role='menu']";

function useApple() {
  return useSyncExternalStore(
    () => () => {},
    () => isApple(navigator.platform),
    () => true,
  );
}

function Keys({ keys, apple }: { keys: Combo[]; apple: boolean }) {
  return (
    <>
      <span aria-hidden="true" className="flex shrink-0 flex-wrap items-center justify-end gap-1">
        {keys.map((combo, i) => (
          <Fragment key={i}>
            {i > 0 && <span className="px-0.5 text-caption text-muted">or</span>}
            {combo.map((key, j) =>
              key === CLICK ? (
                <span key={j} className="text-caption text-muted">
                  + click
                </span>
              ) : (
                <Kbd key={j} className="min-w-5 justify-center">
                  {keyCap(key, apple)}
                </Kbd>
              ),
            )}
          </Fragment>
        ))}
      </span>
      <span className="sr-only">{spokenKeys(keys, apple)}</span>
    </>
  );
}

export function ShortcutSheet({ role }: { role: Role }) {
  const open = useShortcutsOpen();
  const path = usePathname();
  const apple = useApple();
  const said = useSaidAbilities();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!asksForShortcuts(e)) return;
      if (shortcutsOpen()) {
        e.preventDefault();
        setShortcutsOpen(false);
        return;
      }
      if (document.querySelector(OTHER_LAYER)) return;
      e.preventDefault();
      openShortcuts(document.activeElement instanceof HTMLElement ? document.activeElement : null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => setShortcutsOpen(false), [path]);

  useEffect(() => {
    if (open) return;
    const el = takeReturnFocus();
    if (!el?.isConnected) return;
    const frame = requestAnimationFrame(() => el.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const groups = shortcutGroups(path, abilities(role, said));
  return (
    <Dialog
      open={open}
      onOpenChange={setShortcutsOpen}
      size="wide"
      title="Keyboard shortcuts"
      description={
        <>
          Press <Kbd>?</Kbd> again or <Kbd>Esc</Kbd> to close.
        </>
      }
      footer={<DialogClose variant="primary">Done</DialogClose>}
    >
      <div className="flex flex-col gap-5">
        {groups.map((g) => (
          <section key={g.id} aria-labelledby={`shortcuts-${g.id}`}>
            <h3 id={`shortcuts-${g.id}`} className="text-label tracking-[0.06em] text-muted uppercase">
              {g.title}
            </h3>
            <dl className="mt-1.5">
              {g.items.map((item) => (
                <div key={item.does} className="flex min-h-10 items-center justify-between gap-4 border-t border-line py-1.5">
                  <dt className="min-w-0 text-body text-ink">{item.does}</dt>
                  <dd className="m-0">
                    <Keys keys={item.keys} apple={apple} />
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
