"use client";

import { Children, useEffect, useState } from "react";
import { LEAVE_MS, presenceStep, type Presence } from "@/client/leave";
import { reducedMotion } from "@/client/motion";

export function useKept<T>(value: T, show: boolean): T {
  const [kept, setKept] = useState(value);
  if (show && kept !== value) setKept(value);
  return show ? value : kept;
}

export function useLeave(show: boolean, cut = false): boolean {
  const [presence, setPresence] = useState<Presence>({ shown: show, leaving: false });
  const next = presenceStep(presence, show, () => cut || reducedMotion());
  if (next !== presence) setPresence(next);
  const leaving = next.leaving;
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setPresence((p) => (p.leaving ? { ...p, leaving: false } : p)), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [leaving]);
  return leaving;
}

export type LeaveProps = {
  show?: boolean;
  cut?: boolean;
  children?: React.ReactNode;
};

export function Leave({ show, cut, children }: LeaveProps) {
  const on = show ?? Children.toArray(children).length > 0;
  const leaving = useLeave(on, cut);
  const kept = useKept(children, on);
  if (!on && !leaving) return null;
  return (
    <div className="group/leave contents" data-leaving={leaving ? "" : undefined} inert={leaving}>
      {kept}
    </div>
  );
}
