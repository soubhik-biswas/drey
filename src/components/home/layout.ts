import type { GridTileId, HomeData, TileId, WideId } from "./types";

export type HomeRow = { wide: WideId } | { tiles: GridTileId[] };

const isWide = (id: TileId): id is WideId => id === "cover" || id === "actions";

export function shownPieces(data: Pick<HomeData, "layout" | "tiles" | "cover">): TileId[] {
  return data.layout.order.filter((t) => data.tiles.includes(t) && !data.layout.hidden.includes(t) && (t !== "cover" || !!data.cover));
}

// Cover photos and quick actions span the page, so the tiles between them are grouped into grids of their own.
export function homeRows(shown: TileId[], started: boolean): HomeRow[] {
  const rows: HomeRow[] = [];
  for (const id of shown) {
    const last = rows[rows.length - 1];
    if (isWide(id)) rows.push({ wide: id });
    else if (last && "tiles" in last) last.tiles.push(id);
    else rows.push({ tiles: [id] });
  }
  if (started && !rows.some((r) => "tiles" in r)) rows.push({ tiles: [] });
  return rows;
}
