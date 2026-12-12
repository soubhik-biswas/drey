import type { Condition, Rule, RulePack } from "./types";

export type Recipe = { id: string; name: string; pack: RulePack };

export const BY_COLOUR = "{tone}";
export const BY_MONTH = "{year}-{month}";

const kind = (...value: Extract<Condition, { field: "kind" }>["value"]): Condition => ({ field: "kind", op: "is", value });

let n = 0;
function rule(name: string, when: Condition[], to: string): Rule {
  return { id: `r${++n}`, name, enabled: true, match: "all", when, then: { type: "move", to } };
}

const duplicates = () => rule("Duplicates", [{ field: "duplicate", op: "is" }], "Duplicates");
const screenshots = (to = "Screenshots") => rule("Screenshots", [{ field: "screenshot", op: "is" }], to);
const videos = (to = "Videos") => rule("Videos", [kind("video")], to);
const documents = (to = "Documents") => rule("Documents", [kind("document", "spreadsheet", "presentation")], to);
// A screenshot is a picture too, but it only goes where a screenshots rule sends it.
const photos = (to: string) => rule("Photos", [kind("image", "raw"), { field: "screenshot", op: "is-not" }], to);
const media = (to: string) => rule("Photos and videos", [kind("image", "raw", "video")], to);

function recipe(id: string, name: string, rules: Rule[]): Recipe {
  return { id, name, pack: { version: 1, name, rules } };
}

export const RECIPES: Recipe[] = [
  recipe("downloads", "Downloads clean-up", [duplicates(), documents(), screenshots(), videos(), photos("Pictures")]),
  recipe("photos", "Photo clean-up", [duplicates(), screenshots(), videos(), photos(BY_COLOUR)]),
  recipe("colour", "Colour story", [photos(BY_COLOUR)]),
  recipe("months", "By year and month", [media(BY_MONTH)]),
  recipe("photographer", "Photographer", [duplicates(), videos("Footage"), photos(BY_COLOUR)]),
  recipe("student", "Student", [documents("Notes and papers"), screenshots("Lecture screenshots"), videos("Recordings"), photos("Photos")]),
  recipe("creator", "Creator", [videos("Footage"), screenshots("References"), photos(BY_COLOUR), documents("Scripts and briefs")]),
  recipe("freelancer", "Freelancer", [documents("Invoices and contracts"), screenshots("Client feedback"), photos("Assets"), videos("Deliverables"), duplicates()]),
];

export const recipeById = (id: string) => RECIPES.find((r) => r.id === id) ?? null;

export function clonePack(pack: RulePack): RulePack {
  return structuredClone(pack);
}
