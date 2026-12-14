import { beforeEach, describe, expect, it } from "vitest";
import { Client, freshEnv, setupOwner } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { getDb } from "@/lib/db";
import { homeRows, shownPieces } from "@/components/home/layout";
import { TILE_INFO, type HomeCover, type Layout, type TileId } from "@/components/home/types";

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
});

const ALL: TileId[] = ["cover", "actions", "continue", "pinned", "memory", "suggestion", "storage"];
const cover: HomeCover = { kind: "album", albumId: 1, name: "Goa 2026", photos: 4, videos: 0, at: 0, pictures: [] };
const layout = (order: TileId[], hidden: TileId[] = []): Layout => ({ order, hidden, custom: true });

function savedBefore(owner: Client, tiles: string[], hidden: string[]) {
  const id = (getDb().prepare("select id from users where email = 'ritika@example.com'").get() as { id: number }).id;
  getDb()
    .prepare("insert into home_layouts (user_id, tiles, hidden, dismissed, updated_at) values (?, ?, ?, '{}', ?)")
    .run(id, JSON.stringify(tiles), JSON.stringify(hidden), Date.now());
  return owner.get("/home");
}

describe("cover photos and quick actions in the Home layout", () => {
  it("shows both, on top, for someone who never customised Home", async () => {
    const { owner } = await setupOwner(fake);
    const home = await owner.get("/home");
    expect(home.data.layout).toEqual({ order: ALL, hidden: [], custom: false });
    expect(home.data.tiles.slice(0, 2)).toEqual(["cover", "actions"]);
  });

  it("keeps both on top of a layout saved before they could be moved", async () => {
    const { owner } = await setupOwner(fake);
    const home = await savedBefore(owner, ["memory", "pinned", "continue", "suggestion", "storage"], ["storage"]);
    expect(home.data.layout).toEqual({ order: ["cover", "actions", "memory", "pinned", "continue", "suggestion", "storage"], hidden: ["storage"], custom: true });
  });

  it("hides each one, moves them, and brings them back on reset", async () => {
    const { owner } = await setupOwner(fake);
    const noCover = await owner.call("PUT", "/home/layout", { hidden: ["cover"] });
    expect(noCover.data.layout.hidden).toEqual(["cover"]);
    const neither = await owner.call("PUT", "/home/layout", { hidden: ["cover", "actions"] });
    expect(neither.data.layout.hidden).toEqual(["cover", "actions"]);
    expect((await owner.get("/home")).data.layout.hidden).toEqual(["cover", "actions"]);

    const moved = await owner.call("PUT", "/home/layout", { order: ["continue", "actions", "pinned", "cover", "memory", "suggestion", "storage"], hidden: [] });
    expect(moved.data.layout.order).toEqual(["continue", "actions", "pinned", "cover", "memory", "suggestion", "storage"]);
    expect((await owner.get("/home")).data.layout.order.indexOf("cover")).toBe(3);

    const reset = await owner.del("/home/layout");
    expect(reset.data.layout).toEqual({ order: ALL, hidden: [], custom: false });
  });

  it("lets a guest hide them too", async () => {
    const { owner, bucketId } = await setupOwner(fake);
    const share = await owner.post("/shares", { bucket: bucketId, target: "", kind: "user", email: "view@example.com", role: "viewer", endsAt: Date.now() + 86400_000 });
    const guest = new Client();
    await guest.post(`/invites/${share.data.url.split("/invite/")[1]}/accept`, { name: "Ananya Kar", password: "long-enough-pass" });
    expect((await guest.get("/home")).data.layout.order.slice(0, 2)).toEqual(["cover", "actions"]);
    expect((await guest.call("PUT", "/home/layout", { hidden: ["actions"] })).data.layout.hidden).toEqual(["actions"]);
    expect((await owner.get("/home")).data.layout.hidden).toEqual([]);
  });
});

describe("how Home is laid out", () => {
  it("names both pieces in the Customise list", () => {
    expect(TILE_INFO.cover.label).toBe("Cover photos");
    expect(TILE_INFO.actions.label).toBe("Quick actions");
  });

  it("leaves out what is hidden, and the cover when there are no photos for it", () => {
    expect(shownPieces({ layout: layout(ALL), tiles: ALL, cover })).toEqual(ALL);
    expect(shownPieces({ layout: layout(ALL, ["cover"]), tiles: ALL, cover })).toEqual(ALL.filter((t) => t !== "cover"));
    expect(shownPieces({ layout: layout(ALL, ["actions"]), tiles: ALL, cover })).toEqual(ALL.filter((t) => t !== "actions"));
    expect(shownPieces({ layout: layout(ALL), tiles: ALL, cover: null })).toEqual(ALL.filter((t) => t !== "cover"));
  });

  it("puts the two wide pieces on rows of their own, wherever they were moved", () => {
    expect(homeRows(ALL, false)).toEqual([{ wide: "cover" }, { wide: "actions" }, { tiles: ["continue", "pinned", "memory", "suggestion", "storage"] }]);
    expect(homeRows(["continue", "pinned", "actions", "memory", "cover"], false)).toEqual([
      { tiles: ["continue", "pinned"] },
      { wide: "actions" },
      { tiles: ["memory"] },
      { wide: "cover" },
    ]);
    expect(homeRows([], false)).toEqual([]);
  });

  it("keeps a place for the getting-started list when every tile is hidden", () => {
    expect(homeRows(["actions"], true)).toEqual([{ wide: "actions" }, { tiles: [] }]);
    expect(homeRows([], true)).toEqual([{ tiles: [] }]);
    expect(homeRows(["cover", "pinned"], true)).toEqual([{ wide: "cover" }, { tiles: ["pinned"] }]);
  });
});
