import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const signOut = vi.fn<() => Promise<void>>();
const busy = vi.fn((_title: string) => "t1");
const update = vi.fn();

vi.mock("@/components/shell/nav", () => ({ signOut: () => signOut() }));
vi.mock("@/components/ui", () => ({ toast: { busy: (title: string) => busy(title), update: (...a: unknown[]) => update(...a) } }));

async function fresh() {
  vi.resetModules();
  return (await import("@/components/shell/sign-out")).leave;
}

describe("signing out", () => {
  beforeEach(() => {
    signOut.mockReset();
    busy.mockClear();
    update.mockClear();
  });

  it("answers the press at once and ignores a second one while it is under way", async () => {
    signOut.mockReturnValue(new Promise(() => {}));
    const leave = await fresh();
    leave();
    leave();
    expect(busy).toHaveBeenCalledTimes(1);
    expect(busy).toHaveBeenCalledWith("Signing out");
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("says why it failed in the same message and lets the person try again", async () => {
    signOut.mockRejectedValueOnce(new Error("No connection"));
    const leave = await fresh();
    leave();
    await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update).toHaveBeenCalledWith("t1", "Couldn’t sign out", { tone: "bad", description: "No connection" });
    signOut.mockReturnValue(new Promise(() => {}));
    leave();
    expect(signOut).toHaveBeenCalledTimes(2);
  });

  it("goes through the same answer from the ask-for-access form's Switch account link", () => {
    const form = fs.readFileSync(path.join(__dirname, "..", "src", "components", "access", "AskAccess.tsx"), "utf8");
    expect(form).toContain('import { leave } from "@/components/shell/sign-out";');
    expect(form).toContain("onClick={leave}");
    expect(form).not.toContain("signOut");
  });
});
