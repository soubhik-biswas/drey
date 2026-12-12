import { describe, expect, it } from "vitest";
import { isActive, navGroups, navItems, otherPages, uploadFloatsOn } from "@/components/shell/nav";

const labels = (role: "owner" | "guest") => Object.fromEntries(navGroups(role).map((g) => [g.label, g.items.map((i) => i.label)]));

describe("sidebar groups", () => {
  it("puts the owner's pages into five groups", () => {
    expect(labels("owner")).toEqual({
      Files: ["Home", "Library", "Starred", "Tags and smart folders", "Recently deleted"],
      Photos: ["Photos", "Memories", "Places", "Albums"],
      Sharing: ["Sharing", "People", "Access review"],
      Protect: ["Vault", "Phone backup"],
      Manage: ["Clean up", "Cost", "Pending moves", "Activity", "Settings"],
    });
  });

  it("leaves out groups a guest has nothing in", () => {
    expect(labels("guest")).toEqual({
      Files: ["Home", "Shared with you", "Starred", "Tags and smart folders"],
      Photos: ["Photos", "Memories", "Places", "Albums"],
      Protect: ["Phone backup"],
    });
  });

  it("gives search, notifications and file requests one home outside the sidebar", () => {
    const hrefs = navItems("owner").map((i) => i.href);
    for (const href of ["/search", "/notifications", "/shares?tab=requests"]) expect(hrefs).not.toContain(href);
    expect(otherPages("owner").map((p) => p.label)).toEqual(["Search", "Notifications", "File requests"]);
    expect(otherPages("guest").map((p) => p.label)).toEqual(["Search", "Notifications"]);
  });

  it("marks the right page as the current one", () => {
    const current = (path: string) => navItems("owner").filter((i) => isActive(i, path)).map((i) => i.label);
    expect(current("/b/family-drive/Photos")).toEqual(["Library"]);
    expect(current("/shares")).toEqual(["Sharing"]);
    expect(current("/settings/storage/connect")).toEqual(["Settings"]);
    expect(current("/photos/search")).toEqual([]);
    expect(current("/photos")).toEqual(["Photos"]);
  });

  it("floats Upload on a phone only where adding files is the point", () => {
    expect(["/home", "/photos", "/photos/search", "/settings", "/shares", "/cleanup", "/memories"].filter(uploadFloatsOn)).toEqual(["/photos"]);
  });
});
