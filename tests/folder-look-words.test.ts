import { describe, expect, it } from "vitest";
import { lastEmoji, lookWords } from "@/components/library/folder-look";

describe("the emoji field", () => {
  it("keeps the last emoji typed or pasted and turns down plain text", () => {
    expect(lastEmoji("🧾")).toBe("🧾");
    expect(lastEmoji("🧾🌻")).toBe("🌻");
    expect(lastEmoji(" 👨‍👩‍👧 ")).toBe("👨‍👩‍👧");
    expect(lastEmoji("🇮🇳")).toBe("🇮🇳");
    expect(lastEmoji("Taxes")).toBeNull();
    expect(lastEmoji("")).toBeNull();
  });
});

describe("what is said after a change", () => {
  it("names the folder and its new look in plain words", () => {
    expect(lookWords("Taxes", { color: "manage", emoji: "🧾" })).toBe("Taxes is now teal with 🧾");
    expect(lookWords("Taxes", { color: "files" })).toBe("Taxes is now blue");
    expect(lookWords("Taxes", { emoji: "🧾" })).toBe("Taxes now shows 🧾");
    expect(lookWords("Taxes", {})).toBe("Taxes is back to plain");
  });
});
