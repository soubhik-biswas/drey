const PLACES: Record<string, [mine: string, other: string]> = {
  web: ["You, in the browser", "In the browser"],
  phone: ["You, on a phone", "On a phone"],
  link: ["Through a shared link", "Through a shared link"],
  "api token": ["Through an access token", "Through an access token"],
  worker: ["Drey, in the background", "Drey, in the background"],
};

export function sourceLabel(source: string | null, mine: boolean): string {
  const found = PLACES[source ?? "web"];
  if (!found) return source ?? "";
  return found[mine ? 0 : 1];
}

export function actorLabel(actor: string, source: string | null): string {
  return source === "worker" && actor === "Worker" ? "Drey" : actor;
}
