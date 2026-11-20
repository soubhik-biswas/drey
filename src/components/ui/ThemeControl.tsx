"use client";

import { useSyncExternalStore } from "react";
import { getDensity, getTheme, setDensity, setTheme, subscribeTheme, type Density, type ThemeChoice } from "@/client/theme";
import { cn } from "./cn";
import { RadioGroup, Segmented } from "./RadioGroup";

function useTheme(): ThemeChoice {
  return useSyncExternalStore(subscribeTheme, getTheme, () => "auto");
}

function useDensity(): Density {
  return useSyncExternalStore(subscribeTheme, getDensity, () => "comfortable");
}

const themeOptions: { value: ThemeChoice; label: string; caption: string }[] = [
  { value: "auto", label: "Auto", caption: "Matches your device" },
  { value: "light", label: "Light", caption: "Day sketchbook" },
  { value: "dark", label: "Dark", caption: "Night sketchbook" },
];

const swatch = {
  light: { paper: "bg-[#F7F5F0]", ink: "bg-[#141B2B]", line: "bg-[#E2DED5]", action: "bg-[#193F74]" },
  dark: { paper: "bg-[#0F131A]", ink: "bg-[#F1EEE7]", line: "bg-[#2A3241]", action: "bg-[#99C0F8]" },
};

function Pane({ scheme, half }: { scheme: "light" | "dark"; half?: "left" | "right" }) {
  const c = swatch[scheme];
  return (
    <span className={cn("absolute inset-y-0 block p-2.5", c.paper, half === "left" ? "left-0 w-1/2" : half === "right" ? "right-0 w-1/2" : "inset-x-0")}>
      <span className={cn("block h-2.5 w-3/5 rounded-xs", c.ink)} />
      <span className={cn("mt-2.5 block h-2 w-4/5 rounded-xs", c.line)} />
      <span className={cn("mt-3.5 block h-5 w-14 max-w-full rounded-sm", c.action)} />
    </span>
  );
}

function Preview({ mode }: { mode: ThemeChoice }) {
  return (
    <span aria-hidden="true" className="relative block h-[88px] w-full overflow-hidden rounded-[12px] border border-line">
      {mode === "auto" ? (
        <>
          <Pane scheme="light" half="left" />
          <Pane scheme="dark" half="right" />
        </>
      ) : (
        <Pane scheme={mode} />
      )}
    </span>
  );
}

export function ThemeControl({ variant = "cards", className }: { variant?: "cards" | "segmented"; className?: string }) {
  const theme = useTheme();
  if (variant === "segmented") {
    return (
      <Segmented
        aria-label="Theme"
        value={theme}
        onValueChange={setTheme}
        className={className}
        options={[
          { value: "auto", label: "Auto", icon: "devices" },
          { value: "light", label: "Light" },
          { value: "dark", label: "Dark" },
        ]}
      />
    );
  }
  return (
    <RadioGroup<ThemeChoice>
      aria-label="Theme"
      variant="cards"
      value={theme}
      onValueChange={setTheme}
      className={className}
      options={themeOptions.map((o) => ({
        value: o.value,
        label: (
          <span className="flex flex-col gap-2">
            <Preview mode={o.value} />
            <span>{o.label}</span>
          </span>
        ),
        description: o.caption,
      }))}
    />
  );
}

export function DensityControl({ className }: { className?: string }) {
  const density = useDensity();
  return (
    <RadioGroup<Density>
      aria-label="Density"
      variant="cards"
      value={density}
      onValueChange={setDensity}
      className={className}
      options={[
        { value: "comfortable", label: "Comfortable", description: "52 px rows · easier to tap" },
        { value: "compact", label: "Compact", description: "40 px rows · more on screen" },
      ]}
    />
  );
}
