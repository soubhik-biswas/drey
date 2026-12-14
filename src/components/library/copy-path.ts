"use client";

import { toast } from "@/components/ui";

export async function copyPath(key: string) {
  try {
    await navigator.clipboard.writeText(key);
    toast.ok("Path copied", { description: key });
  } catch {
    toast.error("Couldn’t copy the path", { description: "Open Details to select it by hand." });
  }
}
