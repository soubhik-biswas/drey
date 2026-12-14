import { beforeEach, describe, expect, it } from "vitest";
import { Client, freshEnv, scan, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";

let fake: FakeS3;
const B = "family-drive";
beforeEach(() => {
  ({ fake } = freshEnv());
});
const DAY = 86400_000;

const open = (c: Client, bucketId: number, key: string) => c.get(`/edit/text?bucket=${bucketId}&key=${encodeURIComponent(key)}`);

describe("saving edited text as a copy", () => {
  it("writes a new file beside the original and leaves the original as it was", async () => {
    const { owner, bucketId } = await setupOwner(fake, { versioning: false });
    fake.put(B, "Documents/notes.txt", "first draft\r\n");
    await scan(owner, bucketId);
    const doc = await open(owner, bucketId, "Documents/notes.txt");
    expect(doc.data).toMatchObject({ versioning: false, copy: true, eol: "crlf" });

    const copy = await owner.post("/edit/text/copy", { bucket: bucketId, key: "Documents/notes.txt", text: "second draft\n", eol: "crlf", bom: false });
    expect(copy.status).toBe(200);
    expect(copy.data).toMatchObject({ key: "Documents/notes (1).txt", name: "notes (1).txt" });
    expect(fake.current(B, "Documents/notes (1).txt")!.body.toString()).toBe("second draft\r\n");
    expect(fake.current(B, "Documents/notes.txt")!.body.toString()).toBe("first draft\r\n");
    expect(fake.buckets.get(B)!.keys.get("Documents/notes.txt")).toHaveLength(1);

    const row = getDb().prepare("select uploaded_by from objects where key = 'Documents/notes (1).txt'").get() as { uploaded_by: string };
    expect(row.uploaded_by).toBe("Ritika Sen");
    const logged = getDb().prepare("select key from activity where action = 'file.edit-copy'").all() as { key: string }[];
    expect(logged).toEqual([{ key: "Documents/notes (1).txt" }]);
  });

  it("never lands on a name that is already taken", async () => {
    const { owner, bucketId } = await setupOwner(fake, { versioning: false });
    fake.put(B, "todo.md", "a");
    fake.put(B, "todo (1).md", "kept");
    await scan(owner, bucketId);
    const copy = await owner.post("/edit/text/copy", { bucket: bucketId, key: "todo.md", text: "b" });
    expect(copy.data.key).toBe("todo (2).md");
    expect(fake.current(B, "todo (1).md")!.body.toString()).toBe("kept");

    fake.put(B, "todo (3).md", "added from a laptop, not read yet");
    const next = await owner.post("/edit/text/copy", { bucket: bucketId, key: "todo.md", text: "c" });
    expect(next.data.key).toBe("todo (4).md");
    expect(fake.current(B, "todo (3).md")!.body.toString()).toBe("added from a laptop, not read yet");
    expect(fake.current(B, "todo.md")!.body.toString()).toBe("a");
  });

  it("needs edit access to the file and room to add a file beside it", async () => {
    const { owner, bucketId } = await setupOwner(fake, { versioning: false });
    fake.put(B, "Documents/notes.txt", "one");
    fake.put(B, "Documents/photo.jpg", "not text");
    await scan(owner, bucketId);
    const share = async (role: string, target: string) => {
      const s = await owner.post("/shares", { bucket: bucketId, target, kind: "link", role, endsAt: Date.now() + 10 * DAY });
      expect(s.status).toBe(200);
      return new Client({ "x-drey-link": s.data.url.split("/l/")[1] as string });
    };
    const body = { bucket: bucketId, key: "Documents/notes.txt", text: "two" };

    const viewer = await share("viewer", "Documents/");
    expect((await open(viewer, bucketId, "Documents/notes.txt")).data.copy).toBe(false);
    expect((await viewer.post("/edit/text/copy", body)).status).toBe(403);

    const oneFile = await share("editor", "Documents/notes.txt");
    expect((await open(oneFile, bucketId, "Documents/notes.txt")).data.copy).toBe(false);
    expect((await oneFile.post("/edit/text/copy", body)).status).toBe(403);

    const editor = await share("editor", "Documents/");
    expect((await open(editor, bucketId, "Documents/notes.txt")).data.copy).toBe(true);
    expect((await editor.post("/edit/text/copy", body)).data.key).toBe("Documents/notes (1).txt");

    expect((await owner.post("/edit/text/copy", { bucket: bucketId, key: "Documents/photo.jpg", text: "x" })).data.error.code).toBe("not_text");
    expect((await owner.post("/edit/text/copy", { bucket: bucketId, key: "Documents/notes.txt", text: 5 })).status).toBe(400);
    expect((await owner.post("/edit/text/copy", { bucket: bucketId, key: "Documents/notes.txt", text: "é".repeat(1024 ** 2 + 1) })).data.error.code).toBe("too_big");
    expect(fake.liveKeys(B)).toEqual(["Documents/notes (1).txt", "Documents/notes.txt", "Documents/photo.jpg"]);
    expect(fake.current(B, "Documents/notes.txt")!.body.toString()).toBe("one");
  });
});
