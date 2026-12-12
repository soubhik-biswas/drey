import { describe, expect, it } from "vitest";
import { ICON_FILL } from "@/components/ui/icon-fills";
import { iconNames } from "@/components/ui/icon-names";
import { navItems } from "@/components/shell/nav";

describe("two-tone sidebar icons", () => {
  it("has a soft fill for every page in the sidebar, for owners and guests", () => {
    for (const role of ["owner", "guest"] as const) {
      for (const item of navItems(role)) expect(ICON_FILL[item.icon], `${item.label} (${item.icon})`).toBeTruthy();
    }
  });

  it("only names icons that exist", () => {
    for (const name of Object.keys(ICON_FILL)) expect(iconNames).toContain(name);
  });
});
