import { describe, expect, it } from "vitest";
import { storageSummary } from "@/components/shell/nav";

const one = { id: 1, name: "family-drive", reachable: true, bytes: 150 * 1024 ** 3 };

describe("the storage summary at the foot of the sidebar", () => {
  it("is absent until a storage is connected", () => {
    expect(storageSummary([])).toBeNull();
  });

  it("gives the size and names the storage when there is one", () => {
    expect(storageSummary([one])).toEqual({ size: "150 GB", where: "In family-drive", trouble: null });
  });

  it("adds sizes up and counts the connections when there are several", () => {
    const s = storageSummary([one, { id: 2, name: "archive", reachable: true, bytes: 50 * 1024 ** 3 }]);
    expect(s).toEqual({ size: "200 GB", where: "Across 2 storage connections", trouble: null });
  });

  it("says so when a storage cannot be reached", () => {
    expect(storageSummary([{ ...one, reachable: false }])?.trouble).toBe("Can’t be reached right now");
    expect(storageSummary([one, { id: 2, name: "archive", reachable: false, bytes: 1 }])?.trouble).toBe("1 of 2 can’t be reached");
  });
});
