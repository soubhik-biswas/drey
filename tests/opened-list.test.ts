import { afterEach, describe, expect, it, vi } from "vitest";
import { isListId, listAround, listHref, parseList, placeIn, readList, rememberOpened, renamedIn, type ListItem } from "@/client/opened-list";
import { fileHref } from "@/client/format";

const item = (bucketName: string, key: string, bucketId = 1): ListItem => ({ bucketId, bucketName, key, thumb: true });
const BACK = { href: "/photos", label: "Photos" };

const timeline = [
  item("family-drive", "Photos/Goa 2026/beach.jpg"),
  item("family-drive", "Photos/Holi/colours.jpg"),
  item("work", "Shoots/portrait.jpg", 2),
  item("family-drive", "Photos/Goa 2026/sunset.jpg"),
];

afterEach(() => vi.unstubAllGlobals());

describe("walking the list a file was opened from", () => {
  it("takes next and previous from the list, across folders and storages", () => {
    const list = listAround("photos", BACK, timeline, fileHref("family-drive", "Photos/Holi/colours.jpg"));
    const place = placeIn(list, "family-drive", "Photos/Holi/colours.jpg");
    expect(place?.prev?.key).toBe("Photos/Goa 2026/beach.jpg");
    expect(place?.next).toMatchObject({ bucketName: "work", key: "Shoots/portrait.jpg", bucketId: 2 });
    expect(place?.position).toEqual({ index: 2, total: 4 });
    expect(place?.strip.map((i) => i.key)).toEqual(timeline.map((i) => i.key));
  });

  it("stops at both ends of the list", () => {
    const list = listAround("photos", BACK, timeline, fileHref("family-drive", "Photos/Goa 2026/beach.jpg"));
    expect(placeIn(list, "family-drive", "Photos/Goa 2026/beach.jpg")?.prev).toBeNull();
    expect(placeIn(list, "family-drive", "Photos/Goa 2026/sunset.jpg")?.next).toBeNull();
  });

  it("matches the pressed link however its address is written", () => {
    const list = listAround("photos", BACK, [item("family-drive", "Photos/দুর্গা পূজা/it's (1).jpg")], "/v/family-drive/Photos/%E0%A6%A6%E0%A7%81%E0%A6%B0%E0%A7%8D%E0%A6%97%E0%A6%BE%20%E0%A6%AA%E0%A7%82%E0%A6%9C%E0%A6%BE/it's%20(1).jpg");
    expect(list?.items).toHaveLength(1);
  });

  it("falls back to the folder for a file the list doesn't hold, or when there is no list", () => {
    const list = listAround("photos", BACK, timeline, fileHref("family-drive", "Photos/Holi/colours.jpg"));
    expect(placeIn(list, "family-drive", "Documents/budget.csv")).toBeNull();
    expect(placeIn(null, "family-drive", "Photos/Holi/colours.jpg")).toBeNull();
    expect(listAround("photos", BACK, timeline, fileHref("family-drive", "Documents/budget.csv"))).toBeNull();
  });

  it("keeps only the stretch around the opened file and still counts from the start", () => {
    const long = Array.from({ length: 3000 }, (_, i) => item("family-drive", `Photos/p${i}.jpg`));
    const list = listAround("photos", BACK, long, fileHref("family-drive", "Photos/p1500.jpg"))!;
    expect(list.items.length).toBe(1001);
    expect(list.items[0].key).toBe("Photos/p1000.jpg");
    expect(placeIn(list, "family-drive", "Photos/p1500.jpg")?.position).toEqual({ index: 1501, total: 3000 });
    expect(placeIn(list, "family-drive", "Photos/p1500.jpg")?.strip).toHaveLength(41);
  });

  it("shows no count while more of the list is still to load, and the full count when it is known", () => {
    const partly = listAround("photos", BACK, timeline, fileHref("work", "Shoots/portrait.jpg"), null);
    expect(placeIn(partly, "work", "Shoots/portrait.jpg")?.position).toBeNull();
    const counted = listAround("photo-search", BACK, timeline, fileHref("work", "Shoots/portrait.jpg"), 250);
    expect(placeIn(counted, "work", "Shoots/portrait.jpg")?.position).toEqual({ index: 3, total: 250 });
  });

  it("lists a file once when it shows up twice, and keeps nothing but what the viewer needs", () => {
    const twice = [...timeline, { ...timeline[1], name: "colours.jpg", tags: [4] } as ListItem];
    const list = listAround("search", BACK, twice, fileHref("family-drive", "Photos/Holi/colours.jpg"))!;
    expect(list.items).toHaveLength(4);
    expect(list.total).toBe(4);
    expect(Object.keys(list.items[1]).sort()).toEqual(["bucketId", "bucketName", "key", "thumb"]);
  });

  it("keeps a renamed file in its place", () => {
    const list = listAround("photos", BACK, timeline, fileHref("family-drive", "Photos/Holi/colours.jpg"))!;
    const after = renamedIn(list, "family-drive", "Photos/Holi/colours.jpg", "Photos/Holi/2026-03-04 Holi colours.jpg");
    const place = placeIn(after, "family-drive", "Photos/Holi/2026-03-04 Holi colours.jpg");
    expect(place?.prev?.key).toBe("Photos/Goa 2026/beach.jpg");
    expect(place?.next?.key).toBe("Shoots/portrait.jpg");
  });

  it("puts only the list's short name in the address, never other files' names", () => {
    expect(listHref(timeline[0], "photos")).toBe("/v/family-drive/Photos/Goa%202026/beach.jpg?from=photos");
    expect(isListId("photos")).toBe(true);
    expect(isListId("Photos/Holi/colours.jpg")).toBe(false);
    expect(isListId(undefined)).toBe(false);
  });
});

describe("the list kept in the tab", () => {
  const stored = () => JSON.stringify(listAround("search", { href: "/search?q=goa", label: "Search" }, timeline, fileHref("work", "Shoots/portrait.jpg")));

  it("comes back whole for the list the address names", () => {
    expect(parseList(stored(), "search")?.items).toHaveLength(4);
    expect(parseList(stored(), "search")?.href).toBe("/search?q=goa");
  });

  it("is ignored when it belongs to another list, is missing or is damaged", () => {
    expect(parseList(stored(), "photos")).toBeNull();
    expect(parseList(null, "search")).toBeNull();
    expect(parseList("{not json", "search")).toBeNull();
    expect(parseList(JSON.stringify({ id: "search", href: "/search", label: "Search", first: 0, total: 1, items: [{ key: "a.jpg" }] }), "search")).toBeNull();
  });

  it("never sends Back to another site", () => {
    const outside = JSON.stringify({ ...JSON.parse(stored()), href: "//elsewhere.example/search" });
    expect(parseList(outside, "search")).toBeNull();
    expect(parseList(outside.replace("//elsewhere.example/search", "https://elsewhere.example"), "search")).toBeNull();
  });
});

describe("noting the list when a file is opened from it", () => {
  function tab(path = "/photos", search = "") {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      location: { origin: "https://drey.example", pathname: path, search, hash: "" },
      sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
    });
    return store;
  }
  const press = (href: string, more: Partial<{ button: number; metaKey: boolean }> = {}) => {
    const a = { origin: "https://drey.example", pathname: href };
    return { target: { closest: () => a }, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...more } as unknown as React.MouseEvent;
  };

  it("saves the list with the page to go back to", () => {
    tab("/search", "?q=goa");
    rememberOpened("search", "Search", () => timeline)(press(fileHref("work", "Shoots/portrait.jpg")));
    const list = readList("search");
    expect(list?.href).toBe("/search?q=goa");
    expect(list?.label).toBe("Search");
    expect(placeIn(list, "work", "Shoots/portrait.jpg")?.next?.key).toBe("Photos/Goa 2026/sunset.jpg");
    expect(readList("photos")).toBeNull();
  });

  it("leaves the store alone for a folder link, a new-tab press or a file outside the list", () => {
    const store = tab();
    const note = rememberOpened("photos", "Photos", () => timeline);
    note(press("/b/family-drive/Photos"));
    note(press(fileHref("work", "Shoots/portrait.jpg"), { metaKey: true }));
    note(press(fileHref("work", "Shoots/other.jpg")));
    expect(store.size).toBe(0);
  });

  it("reads nothing when the tab has no store", () => {
    vi.stubGlobal("window", {});
    expect(readList("photos")).toBeNull();
  });
});
