import { describe, expect, it } from "vitest";
import { parentOf, samePath, titleFor } from "@/components/shell/back";

describe("where Back goes on a phone", () => {
  it("shows no Back on main sections", () => {
    for (const path of ["/home", "/library", "/photos", "/shares", "/settings"]) expect(parentOf(path, "owner")).toBeNull();
  });

  it("treats the top of a storage as a main section for the owner", () => {
    expect(parentOf("/b/family-drive", "owner")).toBeNull();
    expect(parentOf("/b/family-drive/", "owner")).toBeNull();
  });

  it("goes up one folder, naming it in plain words", () => {
    expect(parentOf("/b/family-drive/Family/Kids", "owner")).toEqual({ href: "/b/family-drive/Family", label: "Family" });
    expect(parentOf("/b/family-drive/Goa%20trip/Day%201", "owner")).toEqual({ href: "/b/family-drive/Goa%20trip", label: "Goa trip" });
    expect(parentOf("/b/family-drive/Family", "owner")).toEqual({ href: "/b/family-drive", label: "family-drive" });
  });

  it("sends a guest back to their shared list until the folder knows better", () => {
    expect(parentOf("/b/family-drive/Family/Kids", "guest")).toEqual({ href: "/shared", label: "Shared with you" });
  });

  it("returns detail pages to their list", () => {
    expect(parentOf("/albums/12", "owner")).toEqual({ href: "/albums", label: "Albums" });
    expect(parentOf("/places/goa", "guest")).toEqual({ href: "/places", label: "Places" });
    expect(parentOf("/vault/3", "owner")).toEqual({ href: "/vault", label: "Vault" });
    expect(parentOf("/settings/storage/connect", "owner")).toEqual({ href: "/settings/storage", label: "Storage" });
  });

  it("lets pages opened from anywhere go back the way they came", () => {
    for (const path of ["/search", "/notifications", "/account", "/photos/search"]) expect(parentOf(path, "owner")?.history).toBe(true);
  });

  it("survives a badly encoded folder name", () => {
    expect(parentOf("/b/drive/%E0%A4/x", "owner")).toEqual({ href: "/b/drive/%E0%A4", label: "%E0%A4" });
  });
});

describe("the phone title before a page names itself", () => {
  it("names a folder by its last segment", () => {
    expect(titleFor("/b/family-drive/Goa%20trip", "owner")).toBe("Goa trip");
    expect(titleFor("/b/family-drive", "owner")).toBe("family-drive");
  });

  it("names sections and their sub pages", () => {
    expect(titleFor("/photos", "owner")).toBe("Photos");
    expect(titleFor("/albums/4", "guest")).toBe("Albums");
    expect(titleFor("/notifications", "guest")).toBe("Notifications");
    expect(titleFor("/nowhere", "owner")).toBeNull();
  });
});

describe("comparing addresses", () => {
  it("ignores how a name was encoded and a trailing slash", () => {
    expect(samePath("/b/d/Goa%20trip/", "/b/d/Goa trip")).toBe(true);
    expect(samePath("/b/d/Goa", "/b/d/Goa trip")).toBe(false);
  });
});
