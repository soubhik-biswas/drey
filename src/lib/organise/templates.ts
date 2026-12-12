import type { Condition, Rule, RulePack } from "./types";

export type Recipe = { id: string; name: string; blurb: string; pack: RulePack };

const kind = (...value: Extract<Condition, { field: "kind" }>["value"]): Condition => ({ field: "kind", op: "is", value });
const named = (value: string): Condition => ({ field: "name", op: "contains", value });

let n = 0;
function rule(name: string, when: Condition[], then: Rule["then"], match: Rule["match"] = "all"): Rule {
  return { id: `r${++n}`, name, enabled: true, match, when, then };
}

function recipe(id: string, name: string, blurb: string, rules: Rule[]): Recipe {
  return { id, name, blurb, pack: { version: 1, name, rules } };
}

const duplicates = () => rule("Duplicate copies", [{ field: "duplicate", op: "is" }], { type: "move", to: "Duplicates" });
const similar = () => rule("Similar shots", [{ field: "similar", op: "is" }], { type: "move", to: "Similar shots" });
const blurry = () => rule("Blurry photos", [{ field: "blurry", op: "is" }], { type: "move", to: "Blurry" });
const screenshots = () => rule("Screenshots", [{ field: "screenshot", op: "is" }], { type: "move", to: "Screenshots/{year}" });

export const RECIPES: Recipe[] = [
  recipe("by-type", "By type", "A folder for each kind of file: Photos, Documents, Videos and so on.", [
    rule("Everything by kind", [], { type: "move", to: "{kind}" }),
  ]),
  recipe("photos-by-date", "Photos by date", "Photos and videos into year and month folders, by the date they were taken.", [
    duplicates(),
    rule("Photos", [kind("image", "raw")], { type: "move", to: "Photos/{year}/{month} {month-name}" }),
    rule("Videos", [kind("video")], { type: "move", to: "Videos/{year}/{month} {month-name}" }),
  ]),
  recipe("downloads", "Downloads clean-up", "Installers, archives, screenshots, documents and media each get a home.", [
    duplicates(),
    rule("Installers", [kind("installer")], { type: "move", to: "Installers" }),
    rule("Archives", [kind("archive")], { type: "move", to: "Archives" }),
    screenshots(),
    rule("Documents", [kind("document", "spreadsheet", "presentation")], { type: "move", to: "Documents/{kind}" }),
    rule("Photos", [kind("image", "raw")], { type: "move", to: "Photos" }),
    rule("Videos and audio", [kind("video", "audio")], { type: "move", to: "{kind}" }),
    rule("Everything else", [], { type: "move", to: "Other" }),
  ]),
  recipe("cleanup", "Photo clean-up", "Copies, near-identical shots and blurry photos set aside. The best shot of each moment stays.", [
    duplicates(),
    similar(),
    blurry(),
    screenshots(),
  ]),
  recipe("photographer", "Photographer", "Shoots by date, RAW files beside their JPEGs, and camera names kept.", [
    duplicates(),
    similar(),
    blurry(),
    rule("RAW files", [kind("raw")], { type: "move", to: "Shoots/{year}/{date}/RAW" }),
    rule("Photos", [kind("image")], { type: "move", to: "Shoots/{year}/{date}" }),
    rule("Videos", [kind("video")], { type: "move", to: "Shoots/{year}/{date}/Video" }),
  ]),
  recipe("creator", "Creator", "Clips by length, project files together, and screenshots out of the way.", [
    duplicates(),
    rule("Quick clips", [kind("video"), { field: "duration", op: "under", value: 10 }], { type: "move", to: "Clips/Quick clips" }),
    rule("Long takes", [kind("video"), { field: "duration", op: "over", value: 60 }], { type: "move", to: "Clips/Long takes" }),
    rule("B-roll", [kind("video")], { type: "move", to: "Clips/B-roll" }),
    rule("Project files", [kind("design")], { type: "move", to: "Projects" }),
    screenshots(),
    rule("Photos", [kind("image", "raw")], { type: "move", to: "Photos/{year}-{month}" }),
    rule("Audio", [kind("audio")], { type: "move", to: "Audio" }),
  ]),
  recipe("freelancer", "Freelancer", "Invoices and receipts by year, contracts together, client work tidy.", [
    duplicates(),
    rule("Invoices and receipts", [named("invoice"), named("receipt"), named("bill")], { type: "move", to: "Finance/{year}" }, "any"),
    rule("Contracts", [named("contract"), named("agreement"), named("nda"), named("proposal")], { type: "move", to: "Contracts" }, "any"),
    rule("Spreadsheets", [kind("spreadsheet")], { type: "move", to: "Finance/Sheets" }),
    rule("Documents", [kind("document", "presentation")], { type: "move", to: "Documents/{year}" }),
    rule("Design files", [kind("design", "font")], { type: "move", to: "Assets/{kind}" }),
    rule("Images", [kind("image", "raw")], { type: "move", to: "Assets/Images" }),
  ]),
  recipe("student", "Student", "Lecture slides, assignments and notes, each in its place.", [
    duplicates(),
    rule("Assignments", [named("assignment"), named("homework"), named("essay"), named("coursework")], { type: "move", to: "Assignments/{year}" }, "any"),
    rule("Lecture slides", [kind("presentation")], { type: "move", to: "Lectures" }),
    rule("Reading and notes", [kind("document")], { type: "move", to: "Notes and reading" }),
    rule("Code", [kind("code")], { type: "move", to: "Code" }),
    screenshots(),
    rule("Images", [kind("image", "raw")], { type: "move", to: "Images" }),
  ]),
  recipe("colour", "Colour story", "Photos grouped by their light: golden hour, night, sky and sea. Videos by length.", [
    duplicates(),
    similar(),
    blurry(),
    screenshots(),
    rule("Night", [kind("image"), { field: "tone", op: "is", value: ["dark"] }], { type: "move", to: "Photos/Night and moody" }),
    rule("Golden hour", [kind("image"), { field: "tone", op: "is", value: ["warm"] }], { type: "move", to: "Photos/Golden hour" }),
    rule("Sky and sea", [kind("image"), { field: "tone", op: "is", value: ["cool"] }], { type: "move", to: "Photos/Sky and sea" }),
    rule("Portraits", [kind("image"), { field: "orientation", op: "is", value: "portrait" }], { type: "move", to: "Photos/Portrait shots" }),
    rule("Everyday", [kind("image")], { type: "move", to: "Photos/Everyday" }),
    rule("Quick clips", [kind("video"), { field: "duration", op: "under", value: 10 }], { type: "move", to: "Videos/Quick clips" }),
    rule("Long takes", [kind("video"), { field: "duration", op: "over", value: 60 }], { type: "move", to: "Videos/Long takes" }),
    rule("B-roll", [kind("video")], { type: "move", to: "Videos/B-roll" }),
  ]),
];

export const recipeById = (id: string) => RECIPES.find((r) => r.id === id) ?? null;

export function clonePack(pack: RulePack): RulePack {
  return structuredClone(pack);
}
