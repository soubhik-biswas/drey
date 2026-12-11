import type { JournalOp, JournalStore, RunRecord } from "./runner";

export function memoryJournal(): JournalStore & { runs: Map<string, { run: RunRecord; ops: JournalOp[] }> } {
  const runs = new Map<string, { run: RunRecord; ops: JournalOp[] }>();
  const clone = <T>(v: T): T => structuredClone(v);
  return {
    runs,
    async createRun(run, ops) {
      runs.set(run.id, { run: clone(run), ops: clone(ops) });
    },
    async updateRun(id, patch) {
      const r = runs.get(id);
      if (r) r.run = { ...r.run, ...clone(patch) };
    },
    async updateOp(id, op) {
      const r = runs.get(id);
      if (r) r.ops[op.index] = clone(op);
    },
    async getRun(id) {
      const r = runs.get(id);
      return r ? clone(r) : null;
    },
    async latest() {
      const all = [...runs.values()].map((r) => r.run).sort((a, b) => b.created - a.created);
      return all[0] ? clone(all[0]) : null;
    },
    async remove(id) {
      runs.delete(id);
    },
  };
}
