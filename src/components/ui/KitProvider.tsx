"use client";

import { useEffect } from "react";
import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import { applyTheme, getTheme, subscribeTheme } from "@/client/theme";
import { ToastHost } from "./Toast";

export function KitProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    applyTheme(getTheme());
    return subscribeTheme(() => applyTheme(getTheme()));
  }, []);
  return (
    <BaseTooltip.Provider delay={500} closeDelay={0}>
      {children}
      <ToastHost />
    </BaseTooltip.Provider>
  );
}
