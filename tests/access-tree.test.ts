import { describe, expect, it } from "vitest";
import { buildAccessTree, coveredBy, coverNote, coverOf, coverPhrase, itemsOf, liftedBy, type AccessItem, type AccessNode } from "@/components/sharing/access-tree";

const DAY = 86400_000;
const SOON = Date.now() + 30 * DAY;
let next = 1;

function item(target: string, role = "viewer", more: Partial<AccessItem> = {}): AccessItem {
  return {
    id: next++,
    bucketId: 1,
    bucketName: "family-drive",
    target,
    targetType: target === "" ? "bucket" : target.endsWith("/") ? "folder" : "file",
    targetName: target,
    kind: "user",
    role,
    endsAt: SOON,
    createdAt: 0,
    status: "active",
    hasPassword: false,
    allowDownload: true,
    lastUsedAt: null,
    message: null,
    url: null,
    person: { id: 1, name: "Dev Sen", email: "dev@example.com" },
    via: null,
    ...more,
  };
}

const family = { group: { id: 7, name: "Family" } };
const shape = (nodes: AccessNode[]): unknown => nodes.map((n) => ({ label: n.label, items: n.items.map((i) => i.id), children: shape(n.children) }));

describe("the access tree", () => {
  it("nests each share under the nearest shared folder above it", () => {
    const photos = item("Photos/");
    const year = item("Photos/2026/Goa/");
    const wedding = item("Wedding/");
    const [root] = buildAccessTree([year, wedding, photos]);
    expect(root).toMatchObject({ bucketId: 1, bucketName: "family-drive", path: "", label: "family-drive", items: [], inherited: null });
    expect(shape(root.children)).toEqual([
      { label: "Photos", items: [photos.id], children: [{ label: "2026 › Goa", items: [year.id], children: [] }] },
      { label: "Wedding", items: [wedding.id], children: [] },
    ]);
  });

  it("folds folders nobody shared into the label", () => {
    const [root] = buildAccessTree([item("Photos/2026/"), item("Docs/tax/2025.pdf")]);
    expect(root.children.map((n) => n.label)).toEqual(["Docs › tax › 2025.pdf", "Photos › 2026"]);
  });

  it("keeps the whole storage on its root and a file under its folder", () => {
    const whole = item("");
    const photos = item("Photos/");
    const file = item("Photos/goa.jpg");
    const [root] = buildAccessTree([file, photos, whole]);
    expect(root.items.map((i) => i.id)).toEqual([whole.id]);
    expect(shape(root.children)).toEqual([{ label: "Photos", items: [photos.id], children: [{ label: "goa.jpg", items: [file.id], children: [] }] }]);
  });

  it("never treats a file as a folder above another path", () => {
    const file = item("Photos/a.jpg");
    const odd = item("Photos/a.jpg/b/");
    const [root] = buildAccessTree([file, odd]);
    expect(root.children.map((n) => n.label)).toEqual(["Photos › a.jpg", "Photos › a.jpg › b"]);
  });

  it("gives each storage its own root, in name order", () => {
    const tree = buildAccessTree([item("A/", "viewer", { bucketId: 2, bucketName: "work" }), item("B/"), item("", "viewer", { bucketId: 3, bucketName: "archive" })]);
    expect(tree.map((n) => [n.bucketName, n.items.length, n.children.length])).toEqual([
      ["archive", 1, 0],
      ["family-drive", 0, 1],
      ["work", 0, 1],
    ]);
  });

  it("puts a person's own share before the same folder from a group", () => {
    const fromGroup = item("Photos/", "editor", { via: family });
    const own = item("Photos/");
    const [root] = buildAccessTree([fromGroup, own]);
    expect(root.children[0].items.map((i) => i.id)).toEqual([own.id, fromGroup.id]);
    expect(itemsOf(buildAccessTree([fromGroup, own]))).toHaveLength(2);
  });

  it("works out the highest role from the folders above, as access does", () => {
    const tree = buildAccessTree([item("", "viewer"), item("Photos/", "editor", { via: family }), item("Photos/2026/", "viewer"), item("Wedding/", "uploader")]);
    const photos = tree[0].children[0];
    expect(photos.inherited).toMatchObject({ role: "viewer", path: "", from: "family-drive" });
    expect(photos.children[0].inherited).toMatchObject({ role: "editor", path: "Photos/", from: "Photos", via: "Family" });
    expect(tree[0].children[1].inherited).toMatchObject({ role: "viewer", path: "" });
  });

  it("ignores ended shares when working out what is inherited", () => {
    const tree = buildAccessTree([item("Photos/", "editor", { status: "ended", endsAt: Date.now() - DAY }), item("Photos/2026/")]);
    expect(tree[0].children[0].children[0].inherited).toBeNull();
  });
});

describe("what already covers a place", () => {
  it("finds the highest role above, nearest folder first on a tie", () => {
    const items = [item("", "editor"), item("Photos/", "editor"), item("Photos/2026/", "viewer")];
    expect(coveredBy(items, 1, "Photos/2026/goa.jpg")).toMatchObject({ role: "editor", path: "Photos/" });
    expect(coveredBy(items, 2, "Photos/2026/")).toBeNull();
  });

  it("counts another share on the same place unless asked for folders above only", () => {
    const own = item("Photos/", "viewer");
    const group = item("Photos/", "editor", { via: family });
    expect(coveredBy([own, group], 1, "Photos/", { except: own.id })).toMatchObject({ id: group.id, via: "Family" });
    expect(coveredBy([own, group], 1, "Photos/", { above: true })).toBeNull();
  });

  it("takes a tree as well as a list", () => {
    const tree = buildAccessTree([item("Photos/", "uploader")]);
    expect(coveredBy(tree, 1, "Photos/new/")).toMatchObject({ role: "uploader" });
  });

  it("says where the role comes from in plain words", () => {
    expect(coverPhrase({ id: 1, role: "editor", path: "Photos/", from: "Photos", endsAt: SOON }, "Photos/2026/")).toBe("Editor through Photos");
    expect(coverPhrase({ id: 1, role: "viewer", path: "", from: "family-drive", endsAt: SOON }, "Photos/")).toBe("Viewer on all of family-drive");
    expect(coverPhrase({ id: 1, role: "editor", path: "Photos/", from: "Photos", via: "Family", endsAt: SOON }, "Photos/2026/")).toBe("Editor through Photos, from Family");
    expect(coverPhrase({ id: 1, role: "editor", path: "Photos/", from: "Photos", via: "Family", endsAt: SOON }, "Photos/")).toBe("Editor through Family");
  });

  it("explains a share that adds nothing, and offers to end it only when nothing is lost", () => {
    const child = item("Photos/2026/", "viewer");
    const higher = coveredBy([item("Photos/", "editor"), child], 1, child.target, { except: child.id });
    expect(coverNote(child, higher)).toEqual({ text: "Editor through Photos, so Viewer here has no effect.", endable: true });
    const same = coveredBy([item("Photos/", "viewer"), child], 1, child.target, { except: child.id });
    expect(coverNote(child, same)).toEqual({ text: "Already covered: Viewer through Photos.", endable: true });
    const sooner = coveredBy([item("Photos/", "viewer", { endsAt: Date.now() + DAY }), child], 1, child.target, { except: child.id });
    expect(coverNote(child, sooner)?.endable).toBe(false);
    expect(coverNote(child, sooner)?.text).toMatch(/^Already covered: Viewer through Photos until /);
    const lower = coveredBy([item("Photos/", "viewer"), item("Photos/2026/", "editor")], 1, "Photos/2026/", { above: true });
    expect(coverNote(item("Photos/2026/", "editor"), lower)).toBeNull();
  });
});

describe("the role shown on a share", () => {
  const WEEK = Date.now() + 7 * DAY;

  it("takes a higher role from a folder above that lasts at least as long", () => {
    const own = item("Photos/2026/", "viewer");
    expect(liftedBy([item("Photos/", "editor"), own], own)).toMatchObject({ role: "editor", path: "Photos/" });
    expect(liftedBy([item("", "uploader", { endsAt: SOON + DAY }), own], own)).toMatchObject({ role: "uploader", path: "" });
  });

  it("keeps the share's own role when the folder above ends first", () => {
    const own = item("Photos/2026/", "viewer");
    expect(liftedBy([item("Photos/", "editor", { endsAt: WEEK, status: "ending" }), own], own)).toBeNull();
  });

  it("passes over a higher role that ends first for a lower one that lasts", () => {
    const own = item("Photos/2026/", "viewer");
    const shares = [item("Photos/", "editor", { endsAt: WEEK }), item("", "uploader"), own];
    expect(liftedBy(shares, own)).toMatchObject({ role: "uploader", path: "" });
  });

  it("is never lifted by a share that is paused, ended, no higher, or on the same place", () => {
    const own = item("Photos/2026/", "viewer");
    expect(liftedBy([item("Photos/", "editor", { status: "paused" }), own], own)).toBeNull();
    expect(liftedBy([item("Photos/", "editor", { status: "ended", endsAt: Date.now() - DAY }), own], own)).toBeNull();
    expect(liftedBy([item("Photos/", "viewer"), own], own)).toBeNull();
    expect(liftedBy([item("Photos/2026/", "editor", { via: family }), own], own)).toBeNull();
  });

  it("leaves a share that has ended as it was", () => {
    const own = item("Photos/2026/", "viewer", { status: "ended", endsAt: Date.now() - DAY });
    expect(liftedBy([item("Photos/", "editor"), own], own)).toBeNull();
  });
});

describe("what stands in for a share", () => {
  const WEEK = Date.now() + 7 * DAY;

  it("counts only shares that last long enough when asked", () => {
    const items = [item("Photos/", "editor", { endsAt: WEEK }), item("", "viewer")];
    expect(coveredBy(items, 1, "Photos/2026/")).toMatchObject({ role: "editor" });
    expect(coveredBy(items, 1, "Photos/2026/", { lasting: SOON })).toMatchObject({ role: "viewer", path: "" });
    expect(coveredBy(items, 1, "Photos/2026/", { lasting: SOON + DAY })).toBeNull();
  });

  it("never counts a paused share", () => {
    expect(coveredBy([item("Photos/", "editor", { status: "paused" })], 1, "Photos/2026/")).toBeNull();
  });

  it("prefers one that lasts as long, so the share can be ended with nothing lost", () => {
    const child = item("Photos/2026/", "viewer");
    const shares = [item("Photos/", "editor", { endsAt: WEEK }), item("", "uploader"), child];
    expect(coverOf(shares, child)).toMatchObject({ role: "uploader", path: "" });
    expect(coverNote(child, coverOf(shares, child))).toEqual({ text: "Uploader on all of family-drive, so Viewer here has no effect.", endable: true });
  });

  it("falls back to one that ends first, and says until when", () => {
    const child = item("Photos/2026/", "uploader");
    const shares = [item("Photos/", "editor", { endsAt: WEEK }), item("", "viewer"), child];
    const cover = coverOf(shares, child);
    expect(cover).toMatchObject({ role: "editor", path: "Photos/" });
    expect(coverNote(child, cover)?.endable).toBe(false);
    expect(coverNote(child, cover)?.text).toMatch(/^Editor through Photos until .+, so Uploader here has no effect until then\.$/);
  });
});
