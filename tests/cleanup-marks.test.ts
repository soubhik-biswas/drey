import { beforeEach, describe, expect, it } from "vitest";
import { freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { deleteBatches, deleteGate, idOf, markedFiles, marksStillListed, permanentCount, suggestedMarks, type PlannedFile } from "@/components/cleanup/delete-plan";

const file = (key: string, size = 1000, bucketId = 1): PlannedFile => ({ bucketId, key, size });
const groups = [
  { files: [file("Haldi/a.jpg"), file("Haldi/a (1).jpg"), file("Haldi/a (2).jpg")] },
  { files: [file("Sangeet/b.jpg"), file("Sangeet/b copy.jpg")] },
];
const limits = { limitFiles: 100, limitGb: 5 };
const kept = { 1: true };
const notKept = { 1: false };

describe("clean up: what is marked to delete", () => {
  it("opens with nothing marked, so there is nothing to delete", () => {
    const onArrival = marksStillListed(new Set(), groups);
    expect(onArrival.size).toBe(0);
    expect(markedFiles(groups, onArrival)).toEqual([]);
    expect(deleteGate(markedFiles(groups, onArrival), kept, limits, "").ready).toBe(false);
    expect(deleteGate(markedFiles(groups, onArrival), notKept, limits, "0").ready).toBe(false);
  });

  it("keeps a person's own marks when the list is read again, and adds none", () => {
    const mine = new Set([idOf(groups[0].files[2]), "1:Gone/old.jpg"]);
    expect([...marksStillListed(mine, groups)]).toEqual([idOf(groups[0].files[2])]);
  });

  it("marks only the suggested files, and never the one worth keeping", () => {
    const marks = suggestedMarks(groups);
    expect([...marks].sort()).toEqual(["1:Haldi/a (1).jpg", "1:Haldi/a (2).jpg", "1:Sangeet/b copy.jpg"]);
    for (const g of groups) expect(marks.has(idOf(g.files[0]))).toBe(false);
    expect(suggestedMarks([{ files: [file("alone.jpg")] }]).size).toBe(0);
    expect(markedFiles(groups, marks)).toHaveLength(3);
  });
});

describe("clean up: the confirm before deleting", () => {
  const three = markedFiles(groups, suggestedMarks(groups));

  it("lets a small delete through when deleted files are kept", () => {
    expect(deleteGate(three, kept, limits, "")).toEqual({ kind: "open", phrase: "", ready: true });
  });

  it("waits for the delete limits before allowing anything", () => {
    expect(deleteGate(three, kept, null, "").ready).toBe(false);
  });

  it("asks for the number of files when a delete cannot be undone", () => {
    expect(permanentCount(three, notKept)).toBe(3);
    expect(permanentCount(three, undefined)).toBe(3);
    expect(deleteGate(three, notKept, limits, "")).toEqual({ kind: "count", phrase: "3", ready: false });
    for (const wrong of ["2", "30", "three", "delete 3", "3 files", "-3", "3.0"]) expect(deleteGate(three, notKept, limits, wrong).ready, wrong).toBe(false);
    expect(deleteGate(three, notKept, limits, " 3 ").ready).toBe(true);
  });

  it("asks for the count even when only some of the files cannot be brought back", () => {
    const mixed = [file("a.jpg", 1000, 1), file("b.jpg", 1000, 2)];
    const gate = deleteGate(mixed, { 1: true, 2: false }, limits, "2");
    expect(gate).toEqual({ kind: "count", phrase: "2", ready: true });
  });

  it("holds the typed number against what is marked now, not what was marked before", () => {
    const many = Array.from({ length: 40 }, (_, i) => file(`Burst/${i}.jpg`));
    expect(deleteGate(many, notKept, limits, "40").ready).toBe(true);
    expect(deleteGate(many.slice(0, 37), notKept, limits, "40").ready).toBe(false);
    expect(deleteGate(many.slice(0, 37), notKept, limits, "37").ready).toBe(true);
  });

  it("reads a typed count with or without the thousands comma", () => {
    const lots = Array.from({ length: 1204 }, (_, i) => file(`Old/${i}.jpg`, 10));
    const wide = { limitFiles: 5000, limitGb: 5 };
    expect(deleteGate(lots, notKept, wide, "1,204").ready).toBe(true);
    expect(deleteGate(lots, notKept, wide, "1204").ready).toBe(true);
  });

  it("asks for the full phrase above the delete limits, whether or not files are kept", () => {
    const many = Array.from({ length: 370 }, (_, i) => file(`Burst/${i}.jpg`));
    for (const recoverable of [kept, notKept]) {
      expect(deleteGate(many, recoverable, limits, "")).toEqual({ kind: "phrase", phrase: "delete 370", ready: false });
      expect(deleteGate(many, recoverable, limits, "370").ready).toBe(false);
      expect(deleteGate(many, recoverable, limits, "delete 369").ready).toBe(false);
      expect(deleteGate(many, recoverable, limits, "Delete 370").ready).toBe(true);
    }
    const heavy = [file("film.mov", 6 * 1024 ** 3)];
    expect(deleteGate(heavy, kept, limits, "").kind).toBe("phrase");
  });

  it("sends each batch with its own count once the big delete is confirmed", () => {
    const many = Array.from({ length: 1100 }, (_, i) => file(`Burst/${i}.jpg`));
    const sent = deleteBatches(many, { confirmed: true });
    expect(sent.map((b) => b.keys.length)).toEqual([500, 500, 100]);
    expect(sent.map((b) => b.confirm)).toEqual(["delete 500", "delete 500", "delete 100"]);
    expect(deleteBatches(many.slice(0, 3), { confirmed: false })).toEqual([{ bucket: 1, keys: ["Burst/0.jpg", "Burst/1.jpg", "Burst/2.jpg"] }]);
  });
});

describe("clean up: what the server still refuses", () => {
  let fake: FakeS3;
  beforeEach(() => {
    ({ fake } = freshEnv());
  });
  const DAY = 86400_000;

  it("lists copies in storage that keeps nothing as not recoverable, and marks none of them itself", async () => {
    const { owner, bucketId } = await setupOwner(fake, { versioning: false });
    fake.put("family-drive", "Phone/IMG_1.jpg", "same-bytes", "STANDARD", new Date(Date.now() - 3 * DAY));
    fake.put("family-drive", "Backup/IMG_1.jpg", "same-bytes", "STANDARD", new Date(Date.now() - DAY));
    await scan(owner, bucketId);

    const r = await owner.get("/cleanup/duplicates");
    expect(r.data.recoverable[bucketId]).toBe(false);
    const listed: { files: PlannedFile[] }[] = r.data.groups;
    expect(listed[0].files[0].key).toBe("Phone/IMG_1.jpg");
    const onArrival = marksStillListed(new Set(), listed);
    expect(markedFiles(listed, onArrival)).toEqual([]);
    const marked = markedFiles(listed, suggestedMarks(listed));
    expect(marked.map((f) => f.key)).toEqual(["Backup/IMG_1.jpg"]);
    expect(deleteGate(marked, r.data.recoverable, { limitFiles: 100, limitGb: 5 }, "")).toEqual({ kind: "count", phrase: "1", ready: false });
    expect(fake.liveKeys("family-drive")).toHaveLength(2);
  });

  it("turns away a big clean-up that comes without its phrase, or with only the count", async () => {
    const { owner, bucketId } = await setupOwner(fake, { versioning: false });
    for (let i = 0; i < 12; i++) fake.put("family-drive", `Burst/p${i}.jpg`, "x");
    await scan(owner, bucketId);
    await owner.patch("/protection", { deleteFiles: 10 });
    const files = Array.from({ length: 12 }, (_, i) => file(`Burst/p${i}.jpg`, 1, bucketId));

    const [plain] = deleteBatches(files, { confirmed: false });
    const refused = await owner.post("/files/delete", plain);
    expect(refused.status).toBe(409);
    expect(refused.data.error.code).toBe("confirm_mass_delete");
    expect((await owner.post("/files/delete", { ...plain, confirm: "12" })).status).toBe(409);
    expect((await owner.post("/files/delete", { ...plain, confirm: "delete 11" })).status).toBe(409);
    expect((await owner.post("/files/delete", { bucket: bucketId, keys: [] })).status).toBe(400);
    expect(fake.liveKeys("family-drive")).toHaveLength(12);

    const [confirmed] = deleteBatches(files, { confirmed: true });
    const ok = await owner.post("/files/delete", confirmed);
    expect(ok.status).toBe(200);
    expect(ok.data).toMatchObject({ deleted: 12, recoverable: false });
    expect(fake.liveKeys("family-drive")).toHaveLength(0);
  });
});
