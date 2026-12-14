import { describe, expect, it } from "vitest";
import { guardWords, phraseMatches } from "@/components/cost/MassDeleteGuard";

const GB = 1024 ** 3;

describe("the typed confirmation", () => {
  const base = { needsConfirm: true, limitFiles: 1000, limitGb: 50 };

  it("explains a folder that cannot be brought back", () => {
    const w = guardWords({ ...base, files: 5579, bytes: 150 * GB, phrase: "wedding-2026", folders: 1, permanent: true, why: "folder" });
    expect(w.title).toBe("This deletes 5,579 files, 150 GB for good.");
    expect(w.reason).toContain("Type the folder’s name");
  });

  it("explains a full folder that can be brought back, and several folders", () => {
    expect(guardWords({ ...base, files: 101, bytes: 1024, phrase: "Big", folders: 1, permanent: false, why: "folder" }).title).toBe("That’s a whole folder: 101 files, 1.0 KB.");
    expect(guardWords({ ...base, files: 201, bytes: 1024, phrase: "delete 201", folders: 2, permanent: false, why: "folder" }).reason).toContain("Type the phrase below");
  });

  it("keeps the size-limit wording for big deletions", () => {
    const w = guardWords({ ...base, files: 1200, bytes: 1024, phrase: "delete 1200", why: "limit" });
    expect(w.title).toBe("That’s more than usual: 1,200 files, 1.0 KB.");
    expect(w.reason).toBe("Deleting more than 1,000 files at once needs a typed confirmation. The limit is in Settings › Protection.");
    expect(guardWords({ ...base, files: 2, bytes: 60 * GB, phrase: "delete 2" }).reason).toContain("more than 50 GB");
  });

  it("accepts the name whatever the capitals, spacing or accent form", () => {
    expect(phraseMatches("  goa   2026 ", "Goa 2026")).toBe(true);
    expect(phraseMatches("Café", "Café")).toBe(true);
    expect(phraseMatches("delete 5579", "delete 5,579")).toBe(true);
    expect(phraseMatches("Goa 2025", "Goa 2026")).toBe(false);
    expect(phraseMatches("", "Goa 2026")).toBe(false);
  });
});
