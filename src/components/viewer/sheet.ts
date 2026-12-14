export const SHEET_ROWS = 1000;
export const SHEET_COLUMNS = 100;
const SHEET_CELLS = 20_000;

export type Sheet = { head: string[]; rows: string[][]; numeric: boolean[]; moreRows: number; moreColumns: number };

export const isSheet = (name: string) => /\.(csv|tsv)$/i.test(name);

// Reads rows the way spreadsheets write them: quoted cells may hold separators, line breaks and doubled quotes.
export function parseRows(text: string, separator: string, keep = Infinity): { rows: string[][]; total: number } {
  const rows: string[][] = [];
  let total = 0;
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let hadQuotes = false;
  const endRow = () => {
    row.push(cell);
    if (row.length > 1 || row[0] !== "" || hadQuotes) {
      if (rows.length < keep) rows.push(row);
      total++;
    }
    row = [];
    cell = "";
    hadQuotes = false;
  };
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && cell === "") {
      quoted = true;
      hadQuotes = true;
    } else if (c === separator) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else cell += c;
  }
  if (cell !== "" || row.length || hadQuotes) endRow();
  return { rows, total };
}

// Spreadsheets in some countries save .csv with semicolons, so the first row decides.
export function sheetSeparator(name: string, text: string): string {
  if (/\.tsv$/i.test(name)) return "\t";
  const start = text.slice(0, 20_000);
  let best = ",";
  let most = parseRows(start, ",", 1).rows[0]?.length ?? 0;
  for (const candidate of [";", "\t"]) {
    const cells = parseRows(start, candidate, 1).rows[0]?.length ?? 0;
    if (cells > most) [best, most] = [candidate, cells];
  }
  return best;
}

const NUMBER = /^[-+]?(?:[₹$€£]\s?)?\d[\d,]*(?:\.\d+)?\s?%?$/;

export function readSheet(name: string, text: string): Sheet {
  const { rows, total } = parseRows(text, sheetSeparator(name, text), SHEET_ROWS + 1);
  const widest = rows.reduce((n, r) => Math.max(n, r.length), 0);
  const columns = Math.min(widest, SHEET_COLUMNS);
  const fit = Math.min(SHEET_ROWS, Math.max(50, Math.floor(SHEET_CELLS / Math.max(1, columns))));
  const pad = (r: string[]) => Array.from({ length: columns }, (_, j) => r[j] ?? "");
  const body = rows.slice(1, fit + 1).map(pad);
  const numeric = Array.from({ length: columns }, (_, j) => {
    const filled = body.map((r) => r[j].trim()).filter(Boolean);
    return filled.length > 0 && filled.every((v) => NUMBER.test(v));
  });
  return { head: pad(rows[0] ?? []), rows: body, numeric, moreRows: Math.max(0, total - 1 - body.length), moreColumns: widest - columns };
}
