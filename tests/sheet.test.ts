import { describe, expect, it } from "vitest";
import { SHEET_COLUMNS, SHEET_ROWS, isSheet, parseRows, readSheet, sheetSeparator } from "@/components/viewer/sheet";

const csv = (text: string) => parseRows(text, ",").rows;

describe("reading a spreadsheet file", () => {
  it("splits plain rows and cells", () => {
    expect(csv("name,city\nRitika,Kolkata\nDev,Pune")).toEqual([
      ["name", "city"],
      ["Ritika", "Kolkata"],
      ["Dev", "Pune"],
    ]);
  });

  it("keeps separators and line breaks that sit inside quotes", () => {
    expect(csv('name,note\n"Sen, Ritika","line one\nline two"\n')).toEqual([
      ["name", "note"],
      ["Sen, Ritika", "line one\nline two"],
    ]);
  });

  it("turns doubled quotes into one, and keeps a quote in the middle of a cell", () => {
    expect(csv('"She said ""hello""",5" pipe\n')).toEqual([['She said "hello"', '5" pipe']]);
  });

  it("keeps empty cells, at the start, middle and end", () => {
    expect(csv(",b,,d,\n,,\n")).toEqual([
      ["", "b", "", "d", ""],
      ["", "", ""],
    ]);
    expect(csv('a\n""\nb')).toEqual([["a"], [""], ["b"]]);
  });

  it("reads Windows, old Mac and Unix line endings the same way", () => {
    const want = [
      ["a", "b"],
      ["1", "2"],
    ];
    expect(csv("a,b\r\n1,2\r\n")).toEqual(want);
    expect(csv("a,b\r1,2\r")).toEqual(want);
    expect(csv("a,b\n1,2")).toEqual(want);
  });

  it("skips blank lines and a marker at the very start of the file", () => {
    expect(csv("﻿a,b\n\n1,2\n\n\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect(parseRows("", ",")).toEqual({ rows: [], total: 0 });
  });

  it("splits on tabs for a .tsv, where commas are ordinary text", () => {
    expect(parseRows('name\tplace\nRitika\t"Salt Lake,\tKolkata"\n', "\t").rows).toEqual([
      ["name", "place"],
      ["Ritika", "Salt Lake,\tKolkata"],
    ]);
    expect(sheetSeparator("people.TSV", "a,b\tc")).toBe("\t");
  });

  it("notices a .csv saved with semicolons or tabs", () => {
    expect(sheetSeparator("a.csv", "name;amount;date\n1;2;3")).toBe(";");
    expect(sheetSeparator("a.csv", "name\tamount\n1\t2")).toBe("\t");
    expect(sheetSeparator("a.csv", 'name,amount\n"a;b;c;d",2')).toBe(",");
    expect(sheetSeparator("a.csv", '"x;y",amount,date')).toBe(",");
    expect(sheetSeparator("a.csv", "")).toBe(",");
  });

  it("reads names in any script", () => {
    expect(csv('নাম,শহর\n"ঋতিকা সেন",কলকাতা\n山田,東京\n')).toEqual([
      ["নাম", "শহর"],
      ["ঋতিকা সেন", "কলকাতা"],
      ["山田", "東京"],
    ]);
  });

  it("counts every row but keeps only as many as asked", () => {
    const text = Array.from({ length: 50 }, (_, i) => `row ${i},x`).join("\n");
    const r = parseRows(text, ",", 10);
    expect(r.rows.length).toBe(10);
    expect(r.total).toBe(50);
  });
});

describe("laying a spreadsheet file out as a table", () => {
  it("uses the first row as headings and fills short rows with empty cells", () => {
    const s = readSheet("guests.csv", "name,city,plus one\nRitika,Kolkata\nDev\nMeera,Pune,yes,extra");
    expect(s.head).toEqual(["name", "city", "plus one", ""]);
    expect(s.rows).toEqual([
      ["Ritika", "Kolkata", "", ""],
      ["Dev", "", "", ""],
      ["Meera", "Pune", "yes", "extra"],
    ]);
    expect(s.moreRows).toBe(0);
    expect(s.moreColumns).toBe(0);
  });

  it("marks a column of numbers so it can line up on the right", () => {
    const s = readSheet("costs.csv", 'item,amount,share,note\nTent,"12,500.50",40%,paid\nFlowers,₹8000,,\nBand,-300,5 %,2 left');
    expect(s.numeric).toEqual([false, true, true, false]);
    expect(readSheet("a.csv", "id,empty\nabc,\n").numeric).toEqual([false, false]);
  });

  it("shows the first thousand rows of a long file and says how many are left", () => {
    const text = ["n,v", ...Array.from({ length: 2500 }, (_, i) => `${i},x`)].join("\n");
    const s = readSheet("long.csv", text);
    expect(s.rows.length).toBe(SHEET_ROWS);
    expect(s.moreRows).toBe(1500);
    expect(s.rows[SHEET_ROWS - 1]).toEqual([String(SHEET_ROWS - 1), "x"]);
  });

  it("shows fewer rows of a very wide file, and no more than a hundred columns", () => {
    const wide = Array.from({ length: 240 }, (_, j) => `c${j}`).join(",");
    const text = Array.from({ length: 600 }, () => wide).join("\n");
    const s = readSheet("wide.csv", text);
    expect(s.head.length).toBe(SHEET_COLUMNS);
    expect(s.moreColumns).toBe(140);
    expect(s.rows.length).toBe(200);
    expect(s.moreRows).toBe(399);
  });

  it("gives an empty file no columns", () => {
    expect(readSheet("empty.csv", "")).toEqual({ head: [], rows: [], numeric: [], moreRows: 0, moreColumns: 0 });
  });

  it("knows which files are spreadsheets", () => {
    expect(isSheet("Guests.CSV")).toBe(true);
    expect(isSheet("people.tsv")).toBe(true);
    expect(isSheet("notes.txt")).toBe(false);
    expect(isSheet("csv")).toBe(false);
  });
});
