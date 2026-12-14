import { describe, expect, it } from "vitest";
import { autoNameKind, nameNote, photoCount, resetLabel } from "@/components/places/place";

const folder = { autoName: "04-groom-portraits_2026-11-24", autoFrom: "folder" as const, renamed: false };
const spot = { autoName: "Near 22.573° N, 88.364° E", autoFrom: "position" as const, renamed: false };

describe("where a place's name came from", () => {
  it("says when the name is only a folder's name", () => {
    expect(nameNote(folder)).toBe("Named after its folder");
  });

  it("says when the name is only a spot on the map", () => {
    expect(nameNote(spot)).toBe("Named from its spot on the map");
  });

  it("says when the name is the nearest town", () => {
    const town = { autoName: "Near Contai, India", autoFrom: "town" as const, renamed: false };
    expect(nameNote(town)).toBe("Named after the nearest town");
    expect(resetLabel({ ...town, renamed: true })).toBe("Use nearest town, Near Contai, India");
  });

  it("says nothing once the owner has named the place", () => {
    expect(nameNote({ ...folder, renamed: true })).toBeNull();
  });

  it("offers to go back to the right kind of name", () => {
    expect(resetLabel({ ...folder, renamed: true })).toBe("Use folder name, 04-groom-portraits_2026-11-24");
    expect(resetLabel({ ...spot, renamed: true })).toBe("Use map position, Near 22.573° N, 88.364° E");
    expect(autoNameKind(spot)).toBe("map position");
  });

  it("counts photos in the singular and the plural", () => {
    expect(photoCount(1)).toBe("1 photo");
    expect(photoCount(5579)).toBe("5,579 photos");
  });
});
