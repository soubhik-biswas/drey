export type Answer = { id: number; status: "approved" | "declined"; targetName: string; decidedAt: number | null };
export type RequestUpdates = { ownerName: string | null; requests: Answer[] };
export type AskedRequest = { id: number; status: "open" | "approved" | "declined"; targetName: string; decidedAt: number | null; seen: boolean };

const dismissed = new Set<number>();

export function unseenAnswers(requests: AskedRequest[]): Answer[] {
  return requests.flatMap((q) => (q.status === "open" || q.seen ? [] : [{ id: q.id, status: q.status, targetName: q.targetName, decidedAt: q.decidedAt }]));
}

// A page restored by Back still carries the answers it was first sent, so the ones already put away stay away.
export function putAway(ids: number[]) {
  for (const id of ids) dismissed.add(id);
}

export const stillShown = (answers: Answer[]): Answer[] => answers.filter((a) => !dismissed.has(a.id));
