import { describe, expect, it } from "vitest";
import { deleteAftermath, deleteSummary, deleteTitle, deletedNotice, withoutDeleted } from "@/components/library/delete-words";

const GB = 1024 ** 3;

describe("what the delete dialog says", () => {
  it("names one thing and counts several", () => {
    expect(deleteTitle(["Photos/a.jpg"])).toBe("Delete a.jpg?");
    expect(deleteTitle(["Photos/Goa 2026/"])).toBe("Delete Goa 2026 and everything inside?");
    expect(deleteTitle(["a.jpg", "b.jpg"])).toBe("Delete 2 items?");
    expect(deleteTitle(["a.jpg", "Trip/"])).toBe("Delete 2 items and everything inside them?");
  });

  it("says how many files and how much data a folder takes with it", () => {
    expect(deleteSummary(["Wedding/"], { files: 5579, bytes: 150 * GB })).toBe("This folder holds 5,579 files, 150 GB. They all go with it.");
    expect(deleteSummary(["Wedding/"], { files: 1, bytes: 1024 })).toBe("This folder holds 1 file, 1.0 KB. It goes with it.");
    expect(deleteSummary(["Wedding/", "notes.txt"], { files: 10, bytes: 2048 })).toBe("That’s 10 files, 2.0 KB in all.");
    expect(deleteSummary(["Empty/"], { files: 0, bytes: 0 })).toBe("This folder is empty.");
  });

  it("says nothing extra for one file, or before the count is in", () => {
    expect(deleteSummary(["a.jpg"], { files: 1, bytes: 10 })).toBeNull();
    expect(deleteSummary(["Wedding/"], null)).toBeNull();
  });

  it("is plain about whether the delete can be undone", () => {
    expect(deleteAftermath(["a.jpg"], false, 1000)).toContain("can’t be undone");
    expect(deleteAftermath(["a.jpg"], true, 1000)).toBe("You can undo this straight after. Later, the owner can bring it back from Recently deleted.");
    expect(deleteAftermath(["a.jpg", "b.jpg"], true, 1000)).toContain("bring them back");
    expect(deleteAftermath(["a.jpg", "b.jpg"], true, 1)).toBe("The owner can bring them back from Recently deleted.");
  });

  it("counts deleted files in real singular and plural", () => {
    expect(deletedNotice(1, true)).toEqual({ title: "Deleted 1 file", description: "You can bring it back from Recently deleted." });
    expect(deletedNotice(9, true)).toEqual({ title: "Deleted 9 files", description: "You can bring them back from Recently deleted." });
    expect(deletedNotice(9, false).description).toBe("This storage doesn’t keep deleted files.");
  });
});

describe("recent files after a delete", () => {
  const recent = [{ key: "zz-test/a.txt" }, { key: "zz-test/deep/b.txt" }, { key: "zz-test-2/c.txt" }, { key: "notes.txt" }];

  it("drops everything under a deleted folder, and nothing beside it", () => {
    expect(withoutDeleted(recent, ["zz-test/"]).map((f) => f.key)).toEqual(["zz-test-2/c.txt", "notes.txt"]);
  });

  it("drops deleted files by exact name", () => {
    expect(withoutDeleted(recent, ["notes.txt"]).map((f) => f.key)).toEqual(["zz-test/a.txt", "zz-test/deep/b.txt", "zz-test-2/c.txt"]);
  });

  it("hands back the same list when nothing in it was deleted", () => {
    expect(withoutDeleted(recent, ["other/"])).toBe(recent);
    expect(withoutDeleted(recent, [])).toBe(recent);
  });
});
