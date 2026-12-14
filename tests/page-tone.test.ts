import { describe, expect, it } from "vitest";
import { GROUP_ART } from "@/components/ui/group-tone";
import { NAV_GROUPS, groupOfPath } from "@/components/shell/nav";

describe("the colour of a page's empty-state drawing", () => {
  it("follows the group the page belongs to", () => {
    expect(groupOfPath("/b/family-drive/Photos/Goa 2026", "owner")).toBe("files");
    expect(groupOfPath("/deleted", "owner")).toBe("files");
    expect(groupOfPath("/photos", "owner")).toBe("photos");
    expect(groupOfPath("/albums/12", "owner")).toBe("photos");
    expect(groupOfPath("/shares", "owner")).toBe("sharing");
    expect(groupOfPath("/access/requests", "owner")).toBe("sharing");
    expect(groupOfPath("/vault", "owner")).toBe("protect");
    expect(groupOfPath("/backup", "guest")).toBe("protect");
    expect(groupOfPath("/settings/about", "owner")).toBe("manage");
    expect(groupOfPath("/cost", "owner")).toBe("manage");
  });

  it("gives a guest the same colours as an owner inside a folder", () => {
    expect(groupOfPath("/b/family-drive/Photos/Goa 2026", "guest")).toBe("files");
    expect(groupOfPath("/shared", "guest")).toBe("files");
    expect(groupOfPath("/photos", "guest")).toBe("photos");
  });

  it("stays plain on pages outside the groups", () => {
    expect(groupOfPath("/search", "owner")).toBeNull();
    expect(groupOfPath("/notifications", "owner")).toBeNull();
    expect(groupOfPath("/vault", "guest")).toBeNull();
  });

  it("has a tint for every group", () => {
    for (const g of NAV_GROUPS) expect(GROUP_ART[g.id]).toContain(`var(--group-${g.id})`);
  });
});
