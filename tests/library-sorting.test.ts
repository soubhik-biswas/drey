import { describe, expect, it } from "vitest";
import {
  DEFAULT_SORTING,
  DIR_WORDS,
  ariaSort,
  flip,
  pickColumn,
  pickSort,
  readSorting,
  sortFiles,
  sortFolders,
  withSort,
  writeSorting,
  type Sorting,
} from "@/components/library/sorting";

const file = (name: string, size: number, lastModified: number, takenAt: number | null = null, kind = "doc") => ({ key: name, name, size, lastModified, takenAt, kind });
const names = (list: { name: string }[]) => list.map((f) => f.name);

describe("the order of a folder's files", () => {
  const list = [file("IMG_10.jpg", 30, 300), file("img_2.jpg", 10, 100), file("Zebra.pdf", 20, 200), file("অনুষ্ঠান.jpg", 5, 50), file("apple.txt", 20, 400)];

  it("starts each field its usual way: names from A, the biggest and the newest first", () => {
    expect(withSort("name")).toEqual({ sort: "name", dir: "asc" });
    expect(withSort("size")).toEqual({ sort: "size", dir: "desc" });
    expect(withSort("modified")).toEqual({ sort: "modified", dir: "desc" });
    expect(withSort("taken")).toEqual({ sort: "taken", dir: "desc" });
    expect(DEFAULT_SORTING).toEqual(withSort("name"));
  });

  it("reads names the way a person does: 2 before 10, capitals mixed in, other scripts after Latin", () => {
    expect(names(sortFiles(list, withSort("name")))).toEqual(["apple.txt", "img_2.jpg", "IMG_10.jpg", "Zebra.pdf", "অনুষ্ঠান.jpg"]);
    expect(names(sortFiles(list, { sort: "name", dir: "desc" }))).toEqual(["অনুষ্ঠান.jpg", "Zebra.pdf", "IMG_10.jpg", "img_2.jpg", "apple.txt"]);
  });

  it("runs size and dates both ways, and settles equal values by name", () => {
    expect(names(sortFiles(list, withSort("size")))).toEqual(["IMG_10.jpg", "apple.txt", "Zebra.pdf", "img_2.jpg", "অনুষ্ঠান.jpg"]);
    expect(names(sortFiles(list, { sort: "size", dir: "asc" }))).toEqual(["অনুষ্ঠান.jpg", "img_2.jpg", "apple.txt", "Zebra.pdf", "IMG_10.jpg"]);
    expect(names(sortFiles(list, withSort("modified")))).toEqual(["apple.txt", "IMG_10.jpg", "Zebra.pdf", "img_2.jpg", "অনুষ্ঠান.jpg"]);
    expect(names(sortFiles(list, { sort: "modified", dir: "asc" }))[0]).toBe("অনুষ্ঠান.jpg");
  });

  it("uses the date a photo was taken, and the last change for everything else", () => {
    const mixed = [file("old-photo.jpg", 1, 900, 10, "image"), file("note.txt", 1, 500), file("new-photo.jpg", 1, 100, 800, "image")];
    expect(names(sortFiles(mixed, withSort("taken")))).toEqual(["new-photo.jpg", "note.txt", "old-photo.jpg"]);
    expect(names(sortFiles(mixed, { sort: "taken", dir: "asc" }))).toEqual(["old-photo.jpg", "note.txt", "new-photo.jpg"]);
  });

  it("leaves the list it was given untouched", () => {
    const before = names(list);
    sortFiles(list, withSort("size"));
    expect(names(list)).toEqual(before);
  });

  it("sorts folders by the same field, with undated folders last whichever way it runs", () => {
    const folders = [
      { key: "b/", name: "b", bytes: 5, lastModified: null },
      { key: "a/", name: "a", bytes: 50, lastModified: 10 },
      { key: "c/", name: "c", bytes: 20, lastModified: 90 },
    ];
    expect(names(sortFolders(folders, withSort("name")))).toEqual(["a", "b", "c"]);
    expect(names(sortFolders(folders, withSort("size")))).toEqual(["a", "c", "b"]);
    expect(names(sortFolders(folders, withSort("modified")))).toEqual(["c", "a", "b"]);
    expect(names(sortFolders(folders, { sort: "taken", dir: "asc" }))).toEqual(["a", "c", "b"]);
  });
});

describe("turning the order round", () => {
  it("flips when the same field is pressed again and starts afresh on a new one", () => {
    expect(flip("asc")).toBe("desc");
    expect(pickSort(withSort("name"), "name")).toEqual({ sort: "name", dir: "desc" });
    expect(pickSort({ sort: "name", dir: "desc" }, "name")).toEqual(withSort("name"));
    expect(pickSort({ sort: "name", dir: "desc" }, "size")).toEqual(withSort("size"));
  });

  it("sorts the Date column by what it shows, and flips whichever date order is already in use", () => {
    expect(pickColumn(withSort("name"), "date")).toEqual(withSort("taken"));
    expect(pickColumn(withSort("taken"), "date")).toEqual({ sort: "taken", dir: "asc" });
    expect(pickColumn(withSort("modified"), "date")).toEqual({ sort: "modified", dir: "asc" });
    expect(pickColumn(withSort("size"), "size")).toEqual({ sort: "size", dir: "asc" });
    expect(pickColumn(withSort("size"), "name")).toEqual(withSort("name"));
  });

  it("tells assistive technology which column is sorted and which way", () => {
    expect(ariaSort(withSort("name"), "name")).toBe("ascending");
    expect(ariaSort(withSort("name"), "size")).toBe("none");
    expect(ariaSort(withSort("size"), "size")).toBe("descending");
    expect(ariaSort(withSort("modified"), "date")).toBe("descending");
    expect(ariaSort({ sort: "taken", dir: "asc" }, "date")).toBe("ascending");
  });

  it("has plain words for both ways of every field", () => {
    for (const words of Object.values(DIR_WORDS)) expect(words.asc).not.toBe(words.desc);
    expect(DIR_WORDS.name.asc).toBe("A to Z");
    expect(DIR_WORDS.size.desc).toBe("Largest first");
  });
});

describe("keeping the order in the address", () => {
  const round = (s: Sorting, search = "") => readSorting(writeSorting(search, s));

  it("leaves the address clean for the usual order", () => {
    expect(writeSorting("", DEFAULT_SORTING)).toBe("");
    expect(writeSorting("?sort=size&dir=asc", DEFAULT_SORTING)).toBe("");
  });

  it("writes only what differs from the usual", () => {
    expect(writeSorting("", withSort("size"))).toBe("?sort=size");
    expect(writeSorting("", { sort: "size", dir: "asc" })).toBe("?sort=size&dir=asc");
    expect(writeSorting("", { sort: "name", dir: "desc" })).toBe("?dir=desc");
  });

  it("keeps everything else that was in the address", () => {
    expect(writeSorting("?p=Photos%2FGoa%2F", { sort: "taken", dir: "asc" })).toBe("?p=Photos%2FGoa%2F&sort=taken&dir=asc");
    expect(writeSorting("?p=Photos%2F&sort=size", DEFAULT_SORTING)).toBe("?p=Photos%2F");
  });

  it("reads back exactly what it wrote", () => {
    for (const s of [withSort("size"), { sort: "size", dir: "asc" }, { sort: "name", dir: "desc" }, withSort("taken"), { sort: "modified", dir: "asc" }] as Sorting[]) expect(round(s)).toEqual(s);
  });

  it("says nothing when the address says nothing, so the order in use can stay", () => {
    expect(readSorting("")).toBeNull();
    expect(readSorting("?p=Photos%2F")).toBeNull();
  });

  it("falls back to the usual order for values it does not know", () => {
    expect(readSorting("?sort=colour")).toEqual(DEFAULT_SORTING);
    expect(readSorting("?sort=size&dir=sideways")).toEqual(withSort("size"));
    expect(readSorting("?dir=desc")).toEqual({ sort: "name", dir: "desc" });
  });
});
