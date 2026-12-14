import { describe, expect, it } from "vitest";
import { sendLabel } from "@/app/r/[token]/words";

describe("the send button on a file request page", () => {
  it("asks for files before anything is chosen instead of offering to send none", () => {
    expect(sendLabel(0, 0)).toBe("Choose files first");
  });

  it("says so when every chosen file is too big or doesn't fit", () => {
    expect(sendLabel(2, 0)).toBe("Nothing here can be sent");
  });

  it("counts what will be sent", () => {
    expect(sendLabel(1, 1)).toBe("Send 1 file");
    expect(sendLabel(5, 3)).toBe("Send 3 files");
  });
});
