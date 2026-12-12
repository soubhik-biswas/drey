import { describe, expect, it } from "vitest";
import { kindOf, looksLikeScreenshot, parseExifDate, orientationOf } from "@/lib/organise/facts";
import { cleanFileName, cleanSegment, destinationDir, renamed, withNumber, unknownTokens } from "@/lib/organise/pattern";
import { validatePack, validateRule } from "@/lib/organise/schema";
import { describeRule, facetsNeeded, firstMatch, conditionMatches } from "@/lib/organise/engine";
import { RECIPES } from "@/lib/organise/templates";
import { readRules } from "@/lib/organise/language";
import type { FileFacts, Rule } from "@/lib/organise/types";

const NOW = new Date(2026, 11, 12, 12).getTime();

function file(name: string, extra: Partial<FileFacts> = {}): FileFacts {
  const dir = extra.dir ?? [];
  return { id: [...dir, name].join("/"), dir, name, ext: name.includes(".") ? name.split(".").pop()!.toLowerCase() : "", kind: kindOf(name), size: 1000, modified: new Date(2025, 6, 4).getTime(), ...extra };
}

let ids = 0;
const makeId = () => `t${++ids}`;

describe("file facts", () => {
  it("knows kinds by extension, including RAW, HEIC and installers", () => {
    expect(kindOf("IMG_0001.HEIC")).toBe("image");
    expect(kindOf("DSC_1.NEF")).toBe("raw");
    expect(kindOf("clip.MOV")).toBe("video");
    expect(kindOf("setup.dmg")).toBe("installer");
    expect(kindOf("report.pdf")).toBe("document");
    expect(kindOf("budget.xlsx")).toBe("spreadsheet");
    expect(kindOf("main.rs")).toBe("code");
    expect(kindOf("mystery")).toBe("other");
    expect(kindOf("noext", "image/png")).toBe("image");
  });
  it("spots screenshots by name in many languages, by folder and by screen shape", () => {
    expect(looksLikeScreenshot(file("Screenshot 2026-01-01 at 10.00.00.png"))).toBe(true);
    expect(looksLikeScreenshot(file("Bildschirmfoto 2026.png"))).toBe(true);
    expect(looksLikeScreenshot(file("スクリーンショット 2026.png"))).toBe(true);
    expect(looksLikeScreenshot(file("a.png", { dir: ["Screenshots"] }))).toBe(true);
    expect(looksLikeScreenshot(file("a.png", { width: 1170, height: 2532 }))).toBe(true);
    expect(looksLikeScreenshot(file("a.png", { width: 1170, height: 2532, camera: "iPhone 15" }))).toBe(false);
    expect(looksLikeScreenshot(file("holiday.jpg", { width: 4032, height: 3024 }))).toBe(false);
  });
  it("reads shape", () => {
    expect(orientationOf(3000, 4000)).toBe("portrait");
    expect(orientationOf(4000, 3000)).toBe("landscape");
    expect(orientationOf(1000, 1000)).toBe("square");
    expect(orientationOf()).toBeUndefined();
  });
  it("parses EXIF dates as wall-clock time", () => {
    expect(parseExifDate("2024:03:05 18:30:00")).toBe(new Date(2024, 2, 5, 18, 30).getTime());
    expect(parseExifDate("garbage")).toBeUndefined();
    expect(parseExifDate(new Date(2020, 0, 1))).toBe(new Date(2020, 0, 1).getTime());
  });
});

describe("destination patterns", () => {
  const photo = file("IMG_1.jpg", { taken: new Date(2026, 11, 1).getTime(), camera: "Canon EOS R5" });
  it("fills tokens from the date taken, falling back to the change date", () => {
    expect(destinationDir("Photos/{year}/{month} {month-name}", photo)).toEqual(["Photos", "2026", "12 December"]);
    expect(destinationDir("{kind}/{camera}", photo)).toEqual(["Photos", "Canon EOS R5"]);
    expect(destinationDir("{year}", file("a.pdf"))).toEqual(["2025"]);
    expect(destinationDir("{ext}", file("a.pdf"))).toEqual(["PDF"]);
  });
  it("keeps destinations inside the folder whatever the pattern says", () => {
    expect(destinationDir("../../etc/passwd", photo)).toEqual(["etc", "passwd"]);
    expect(destinationDir("./a/./b//c/", photo)).toEqual(["a", "b", "c"]);
    expect(destinationDir("..\\..\\win", photo)).toEqual(["win"]);
    expect(destinationDir("{name}", file("..", { name: ".." }))).toEqual([]);
  });
  it("cleans names without losing non-Latin text", () => {
    expect(cleanSegment("Fotos: ¿Qué? <2026>")).toBe("Fotos- ¿Qué- -2026-");
    expect(cleanSegment("写真 2026")).toBe("写真 2026");
    expect(cleanSegment("CON")).toBe("CON_");
    expect(cleanSegment("trailing dots...")).toBe("trailing dots");
    expect(cleanSegment(".hidden")).toBe("hidden");
    expect(cleanSegment("é")).toBe("é");
  });
  it("cuts long names to 255 bytes and keeps the extension", () => {
    const long = cleanFileName("日".repeat(200), "jpg");
    expect(new TextEncoder().encode(long).length).toBeLessThanOrEqual(255);
    expect(long.endsWith(".jpg")).toBe(true);
  });
  it("renames keep the real extension and its case", () => {
    expect(renamed("{date} {name}", photo)).toBe("2026-12-01 IMG_1.jpg");
    expect(renamed("{date}", file("Clip.MOV", { modified: new Date(2024, 0, 2).getTime() }))).toBe("2024-01-02.MOV");
    expect(withNumber("photo.jpg", 2)).toBe("photo (2).jpg");
    expect(withNumber("README", 1)).toBe("README (1)");
  });
  it("lists unknown tokens", () => {
    expect(unknownTokens("{year}/{place}/{bogus}")).toEqual(["place", "bogus"]);
  });
});

describe("rule schema", () => {
  const ok: Rule = { id: "a", name: "Photos", enabled: true, match: "all", when: [{ field: "kind", op: "is", value: ["image"] }], then: { type: "move", to: "Photos/{year}" } };
  it("accepts a well-formed rule", () => {
    expect(validateRule(ok)).toEqual({ ok: true, value: ok });
  });
  it("rejects unknown fields, actions, tokens and bad values", () => {
    const bad = (r: unknown) => {
      const v = validateRule(r);
      expect(v.ok).toBe(false);
      return v.ok ? [] : v.errors;
    };
    expect(bad({ ...ok, script: "rm -rf" }).join()).toMatch(/script/);
    expect(bad({ ...ok, then: { type: "delete" } }).join()).toMatch(/delete/);
    expect(bad({ ...ok, then: { type: "move", to: "{place}" } }).join()).toMatch(/place/);
    expect(bad({ ...ok, when: [{ field: "kind", op: "is", value: ["spaceship"] }] }).join()).toMatch(/one of/);
    expect(bad({ ...ok, when: [{ field: "size", op: "over", value: -1 }] }).join()).toMatch(/number/);
    expect(bad({ ...ok, when: [{ field: "date", op: "before", value: "yesterday" }] }).join()).toMatch(/date like/);
    expect(bad({ ...ok, when: [{ field: "regex", op: "is", value: ".*" }] }).join()).toMatch(/regex/);
    expect(bad({ ...ok, id: "../../x" }).join()).toMatch(/id/);
    expect(bad({ ...ok, name: "x".repeat(500) }).join()).toMatch(/longer/);
    expect(bad({ ...ok, when: Array(11).fill(ok.when[0]) }).join()).toMatch(/at most 10/);
  });
  it("validates packs, including hostile ones", () => {
    expect(validatePack({ version: 1, name: "Mine", rules: [ok] }).ok).toBe(true);
    expect(validatePack({ version: 2, name: "Mine", rules: [ok] }).ok).toBe(false);
    expect(validatePack({ version: 1, name: "Mine", rules: [ok, ok] }).ok).toBe(false);
    expect(validatePack({ version: 1, name: "Mine", rules: Array(51).fill(ok) }).ok).toBe(false);
    expect(validatePack(null).ok).toBe(false);
    expect(validatePack({ version: 1, name: "x", rules: [{ __proto__: { polluted: true }, ...ok }] }).ok).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
  it("every recipe is a valid pack", () => {
    for (const r of RECIPES) {
      const v = validatePack(r.pack);
      expect(v.ok, `${r.id}: ${v.ok ? "" : v.errors.join("; ")}`).toBe(true);
    }
  });
});

describe("rule engine", () => {
  const rules: Rule[] = [
    { id: "dup", name: "Dupes", enabled: true, match: "all", when: [{ field: "duplicate", op: "is" }], then: { type: "move", to: "Duplicates" } },
    { id: "off", name: "Off", enabled: false, match: "all", when: [], then: { type: "flag" } },
    { id: "big", name: "Big", enabled: true, match: "any", when: [{ field: "size", op: "over", value: 5e6 }, { field: "name", op: "contains", value: "RAW" }], then: { type: "move", to: "Big" } },
    { id: "rest", name: "Rest", enabled: true, match: "all", when: [], then: { type: "move", to: "{kind}" } },
  ];
  it("runs rules top to bottom, first match wins, disabled rules skipped", () => {
    expect(firstMatch(rules, file("a.jpg", { duplicateOf: "b.jpg", size: 9e9 }), NOW)?.id).toBe("dup");
    expect(firstMatch(rules, file("a.jpg", { size: 9e6 }), NOW)?.id).toBe("big");
    expect(firstMatch(rules, file("my raw stuff.jpg"), NOW)?.id).toBe("big");
    expect(firstMatch(rules, file("a.jpg"), NOW)?.id).toBe("rest");
    expect(firstMatch([], file("a.jpg"), NOW)).toBeNull();
  });
  it("matches dates by day, and age by days", () => {
    const f = file("a.jpg", { taken: new Date(2024, 5, 15, 23, 59).getTime() });
    expect(conditionMatches({ field: "date", op: "before", value: "2024-06-16" }, f, NOW)).toBe(true);
    expect(conditionMatches({ field: "date", op: "before", value: "2024-06-15" }, f, NOW)).toBe(false);
    expect(conditionMatches({ field: "date", op: "after", value: "2024-06-14" }, f, NOW)).toBe(true);
    expect(conditionMatches({ field: "date", op: "after", value: "2024-06-15" }, f, NOW)).toBe(false);
    expect(conditionMatches({ field: "date", op: "older-than", value: 365 }, f, NOW)).toBe(true);
    expect(conditionMatches({ field: "date", op: "newer-than", value: 30 }, f, NOW)).toBe(false);
  });
  it("name matching ignores case and handles non-Latin text", () => {
    expect(conditionMatches({ field: "name", op: "contains", value: "INVOICE" }, file("invoice-42.pdf"), NOW)).toBe(true);
    expect(conditionMatches({ field: "name", op: "starts-with", value: "Rechnung" }, file("rechnung März.pdf"), NOW)).toBe(true);
    expect(conditionMatches({ field: "name", op: "ends-with", value: "_final" }, file("cut_final.mov"), NOW)).toBe(true);
    expect(conditionMatches({ field: "name", op: "contains", value: "領収書" }, file("2026 領収書.pdf"), NOW)).toBe(true);
  });
  it("asks only for the facts the rules need", () => {
    expect([...facetsNeeded(rules)].sort()).toEqual(["duplicates"]);
    expect([...facetsNeeded(RECIPES.find((r) => r.id === "colour")!.pack.rules)].sort()).toEqual(["dimensions", "tone"]);
    expect([...facetsNeeded(RECIPES.find((r) => r.id === "months")!.pack.rules)].sort()).toEqual(["exif"]);
  });
  it("describes rules in words", () => {
    expect(describeRule(rules[0])).toBe("Files that are duplicate copies: move to Duplicates");
    expect(describeRule(rules[3])).toBe("Everything else: move to {kind}");
  });
});

describe("plain language", () => {
  const one = (text: string) => {
    const r = readRules(text, makeId);
    expect(r).toHaveLength(1);
    expect(r[0].errors).toEqual([]);
    return r[0];
  };
  it.each([
    ["Put photos into folders by year and month", { when: [{ field: "kind", op: "is", value: ["image", "raw"] }], then: { type: "move", to: "Photos/{year}/{month} {month-name}" } }],
    ["move screenshots to Screenshots", { when: [{ field: "screenshot", op: "is" }], then: { type: "move", to: "Screenshots" } }],
    ["PDFs bigger than 5 MB go into Big PDFs", { when: [{ field: "extension", op: "is", value: ["pdf"] }, { field: "size", op: "over", value: 5_000_000 }], then: { type: "move", to: "Big PDFs" } }],
    ["copy invoices into the Finance folder", { when: [{ field: "name", op: "contains", value: "invoice" }], then: { type: "copy", to: "Finance" } }],
    ["videos longer than 1 minute to Videos/Long takes", { when: [{ field: "kind", op: "is", value: ["video"] }, { field: "duration", op: "over", value: 60 }], then: { type: "move", to: "Videos/Long takes" } }],
    ["sort everything by type", { when: [], then: { type: "move", to: "{kind}" } }],
    ["files older than 2 years into Archive", { when: [{ field: "date", op: "older-than", value: 730 }], then: { type: "move", to: "Archive" } }],
    ["photos taken in 2022 into Old photos", { when: [{ field: "kind", op: "is", value: ["image", "raw"] }, { field: "date", op: "after", value: "2021-12-31" }, { field: "date", op: "before", value: "2023-01-01" }], then: { type: "move", to: "Old photos" } }],
    ["flag duplicates", { when: [{ field: "duplicate", op: "is" }], then: { type: "flag" } }],
    ["rename photos with the date and name", { when: [{ field: "kind", op: "is", value: ["image", "raw"] }], then: { type: "rename", rename: "{date} {name}" } }],
    ["tag receipts as Taxes 2026", { when: [{ field: "name", op: "contains", value: "receipt" }], then: { type: "tag", tag: "Taxes 2026" } }],
    ["put photos with location into Travel by year", { when: [{ field: "kind", op: "is", value: ["image", "raw"] }, { field: "location", op: "has" }], then: { type: "move", to: "Travel/{year}" } }],
    ["move files named \"draft\" into Drafts", { when: [{ field: "name", op: "contains", value: "draft" }], then: { type: "move", to: "Drafts" } }],
    ["put dark photos into Night", { when: [{ field: "kind", op: "is", value: ["image", "raw"] }, { field: "tone", op: "is", value: ["dark"] }], then: { type: "move", to: "Night" } }],
  ])("%s", (text, expected) => {
    const r = one(text);
    expect(r.rule).toMatchObject(expected);
  });
  it("keeps the folder name's own case and letters", () => {
    expect(one("move PDFs into Rechnungen 2026").rule?.then).toEqual({ type: "move", to: "Rechnungen 2026" });
    expect(one("put photos into 写真").rule?.then).toEqual({ type: "move", to: "写真" });
  });
  it("lists words it did not understand", () => {
    expect(one("put the wobbly photos into Odd").unknown).toEqual(["wobbly"]);
    const french = one("Mettez les photos dans Vacances");
    expect(french.rule?.then).toEqual({ type: "move", to: "Photos" });
    expect(french.unknown).toEqual(["mettez", "les", "dans", "vacances"]);
  });
  it("reads several rules from several lines", () => {
    const r = readRules("Screenshots into Screens\nvideos into Clips; everything else by type", makeId);
    expect(r.map((x) => x.rule?.then)).toEqual([
      { type: "move", to: "Screens" },
      { type: "move", to: "Clips" },
      { type: "move", to: "{kind}" },
    ]);
  });
  it("never produces a rule that fails the schema", () => {
    for (const t of ["into {place}", "move to ../../", "rename to {evil}", "", "?!", "copy copy copy"]) {
      for (const r of readRules(t, makeId)) if (r.rule) expect(validateRule(r.rule).ok).toBe(true);
    }
  });
});

describe("photo sense in rules", () => {
  it("matches similar shots and blurry photos", () => {
    const shot = file("IMG_2.jpg", { similarOf: "IMG_1.jpg", blurry: true });
    expect(conditionMatches({ field: "similar", op: "is" }, shot, NOW)).toBe(true);
    expect(conditionMatches({ field: "similar", op: "is-not" }, file("IMG_1.jpg"), NOW)).toBe(true);
    expect(conditionMatches({ field: "blurry", op: "is" }, shot, NOW)).toBe(true);
    expect(conditionMatches({ field: "blurry", op: "is-not" }, file("IMG_1.jpg", { blurry: false }), NOW)).toBe(true);
  });
  it("understands similar and blurry in plain words", () => {
    const [blurry] = readRules("Move blurry photos into Review", () => "x");
    expect(blurry.rule?.when).toEqual(expect.arrayContaining([{ field: "blurry", op: "is" }]));
    expect(blurry.rule?.then).toMatchObject({ type: "move", to: "Review" });
    const [burst] = readRules("near duplicates to Similar", () => "y");
    expect(burst.rule?.when).toEqual([{ field: "similar", op: "is" }]);
  });
  it("accepts the new conditions in shared rules", () => {
    const pack = { version: 1, name: "Clean", rules: [{ id: "a", name: "Blurry", enabled: true, match: "all", when: [{ field: "blurry", op: "is" }], then: { type: "move", to: "Blurry" } }] };
    expect(validatePack(pack).ok).toBe(true);
    expect(validatePack({ ...pack, rules: [{ ...pack.rules[0], when: [{ field: "blurry", op: "maybe" }] }] }).ok).toBe(false);
  });
});
