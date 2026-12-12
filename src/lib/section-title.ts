import type { Metadata } from "next";
import { dreyName } from "./auth";

// A plain title on a layout drops the "· name" ending for the pages under it, so a section restates it.
export function sectionTitle(title: string): Metadata {
  return { title: { default: title, template: `%s · ${dreyName()}` } };
}
