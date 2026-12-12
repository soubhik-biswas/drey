"use client";

import { createContext, useContext } from "react";
import type { GroupTone } from "./group-tone";

const ToneContext = createContext<GroupTone | null>(null);

export function ToneScope({ tone, children }: { tone: GroupTone | null; children: React.ReactNode }) {
  return <ToneContext.Provider value={tone}>{children}</ToneContext.Provider>;
}

export const useTone = () => useContext(ToneContext);
