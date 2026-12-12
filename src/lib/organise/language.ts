import { KIND_LABEL, TONE_LABEL } from "./facts";
import { validateRule } from "./schema";
import { describeRule } from "./engine";
import type { Action, Condition, Kind, Rule, Tone } from "./types";

// Turns plain words into a rule. It never touches files: the result is validated and shown back before anything runs.

export type Reading = { sentence: string; rule: Rule | null; understood: string; unknown: string[]; errors: string[] };

const KIND_WORDS: [RegExp, Kind[], string][] = [
  [/\b(raw files?|raws|raw photos?)\b/, ["raw"], "RAW photos"],
  [/\b(photos?|pictures?|pics|images?|jpe?gs)\b/, ["image", "raw"], "Photos"],
  [/\b(videos?|movies?|clips?|footage|recordings? of the screen)\b/, ["video"], "Videos"],
  [/\b(music|songs?|audio|podcasts?|voice ?notes?|recordings?)\b/, ["audio"], "Audio"],
  [/\b(spreadsheets?|sheets|excel files?)\b/, ["spreadsheet"], "Spreadsheets"],
  [/\b(slides?|slide decks?|decks?|presentations?|powerpoints?|keynotes?)\b/, ["presentation"], "Presentations"],
  [/\b(documents?|docs|word files?|text files?|ebooks?)\b/, ["document"], "Documents"],
  [/\b(zips?|archives?|compressed files?)\b/, ["archive"], "Archives"],
  [/\b(installers?|dmgs?|setup files?|apps?|programs?)\b/, ["installer"], "Installers"],
  [/\b(code|scripts?|source files?)\b/, ["code"], "Code"],
  [/\b(fonts?)\b/, ["font"], "Fonts"],
  [/\b(design files?|psds?|figma files?|project files?)\b/, ["design"], "Design files"],
];

const EXT_WORDS = /\b(pdf|png|jpe?g|gif|heic|webp|mp4|mov|mp3|wav|docx?|xlsx?|csv|pptx?|zip|dmg|exe|svg|txt|md|psd|ai|epub|mkv)s?\b(?:\s+files?)?/g;

const NAME_SUBJECTS: [RegExp, string, string][] = [
  [/\binvoices?\b/, "invoice", "Invoices"],
  [/\breceipts?\b/, "receipt", "Receipts"],
  [/\bcontracts?\b/, "contract", "Contracts"],
  [/\bstatements?\b/, "statement", "Statements"],
  [/\b(payslips?|pay slips?)\b/, "payslip", "Payslips"],
  [/\btickets?\b/, "ticket", "Tickets"],
  [/\bboarding pass(es)?\b/, "boarding pass", "Boarding passes"],
  [/\b(resumes?|cvs?)\b/, "cv", "CVs"],
  [/\bwallpapers?\b/, "wallpaper", "Wallpapers"],
];

const TONE_WORDS: [RegExp, Tone][] = [
  [/\b(dark|night|nighttime|moody)\b/, "dark"],
  [/\b(warm|golden|sunsets?|sunrises?)\b/, "warm"],
  [/\b(blue|sky|sea|ocean|beach)\b/, "cool"],
  [/\b(green|leafy|nature|forest)\b/, "green"],
  [/\b(bright|light|airy)\b/, "bright"],
];

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const SIZE_UNIT: Record<string, number> = { b: 1, byte: 1, bytes: 1, kb: 1e3, k: 1e3, mb: 1e6, m: 1e6, gb: 1e9, g: 1e9, tb: 1e12 };
const TIME_UNIT: Record<string, number> = { s: 1, sec: 1, secs: 1, second: 1, seconds: 1, min: 60, mins: 60, minute: 60, minutes: 60, h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600 };
const DAY_UNIT: Record<string, number> = { day: 1, days: 1, week: 7, weeks: 7, month: 30, months: 30, year: 365, years: 365 };

const STOP = new Set(
  "a an the my all every each any of and or that are is which with go goes should please them they it its those these files file folder folders put move sort send keep group organise organize tidy file into to in for me some from by as also only just be gets get place taken".split(" "),
);

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const lastDay = (y: number, m: number) => new Date(y, m, 0).getDate();

function grouping(words: string): string | null {
  const w = words.replace(/\s+/g, " ").trim();
  if (/^(year and month|month and year|year\/month|month)$/.test(w)) return "{year}/{month} {month-name}";
  if (/^year$/.test(w)) return "{year}";
  if (/^(date|day|date taken|day taken)$/.test(w)) return "{date}";
  if (/^(type|kind|file type)$/.test(w)) return "{kind}";
  if (/^(extension|ext|format)$/.test(w)) return "{ext}";
  if (/^camera$/.test(w)) return "{camera}";
  if (/^(colou?r|tone|light)$/.test(w)) return "{tone}";
  return null;
}

function renamePattern(words: string): string {
  if (/\{[a-z-]+\}/.test(words)) return words.trim();
  const parts: [number, string][] = [];
  const find = (re: RegExp, token: string) => {
    const m = re.exec(words);
    if (m) parts.push([m.index, token]);
  };
  find(/\bdate\b/, "{date}");
  find(/\byear\b/, "{year}");
  find(/\bcamera\b/, "{camera}");
  find(/\b(original |old |own |file )?name\b/, "{name}");
  if (!parts.length) return "{date} {name}";
  if (!parts.some(([, t]) => t === "{name}")) parts.push([Infinity, "{name}"]);
  return parts.sort((a, b) => a[0] - b[0]).map(([, t]) => t).join(" ");
}

function splitSentences(text: string): string[] {
  return text
    .split(/\n|;|\.(?=\s|$)|\bthen\b|\band also\b/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 1);
}

function parseSentence(sentence: string, makeId: () => string): Reading {
  const original = " " + sentence.trim().replace(/[.!]+$/, "").replace(/[“”]/g, '"').replace(/[‘’]/g, "'") + " ";
  let rest = [...original].map((c) => (c.toLowerCase().length === c.length ? c.toLowerCase() : c)).join("");
  const blank = (at: number, len: number) => {
    rest = rest.slice(0, at) + " ".repeat(len) + rest.slice(at + len);
  };
  const used = (m: RegExpExecArray | RegExpMatchArray | null) => {
    if (m && m.index !== undefined) blank(m.index, m[0].length);
  };
  const when: Condition[] = [];
  let subject = "";

  let action: Action["type"] = "move";
  let tagName = "";
  let renameWords = "";
  let m: RegExpExecArray | null;
  if ((m = /\b(rename|name them|call them)\b/.exec(rest))) {
    action = "rename";
    const after = m.index + m[0].length;
    const tail = /\s(to|as|with|using)\s/.exec(rest.slice(after));
    used(m);
    if (tail) {
      const at = after + tail.index;
      renameWords = rest.slice(at + tail[0].length);
      blank(at, rest.length - at);
    }
  } else if ((m = /\b(tag|label)\b/.exec(rest))) {
    action = "tag";
    used(m);
    const named = /\sas\s+"?([^"]+?)"?\s*$/.exec(rest) ?? /\s(?:with|called|named)\s+"([^"]+)"\s*$/.exec(rest);
    if (named) {
      const at = named.index + named[0].indexOf(named[1]);
      tagName = original.slice(at, at + named[1].length).trim();
      used(named);
    }
  } else if ((m = /\b(flag|mark|highlight)\b/.exec(rest))) {
    action = "flag";
    used(m);
  } else if ((m = /\bcopy\b/.exec(rest))) {
    action = "copy";
    used(m);
  }

  let groupBy: string | null = null;
  if ((m = /\b(?:by|per|for each)\s+((?:the\s+)?[a-z/]+(?:\s+and\s+[a-z]+)?(?:\s+taken)?)\b/.exec(rest))) {
    const g = grouping(m[1].replace(/^the\s+/, ""));
    if (g) {
      groupBy = g;
      used(m);
    }
  }

  let dest = "";
  if (action === "move" || action === "copy") {
    const into =
      [...rest.matchAll(/\s(into|to|under)\s/g)].pop() ??
      [...rest.matchAll(/\s(in)\s(?!the last|the past|\d{4}|(?:january|february|march|april|may|june|july|august|september|october|november|december)\b|portrait|landscape|square)/g)].pop();
    if (into && into.index !== undefined) {
      const start = into.index + into[0].length;
      if (rest.slice(start).trim()) {
        dest = original.slice(start, rest.trimEnd().length).trim();
        blank(into.index, rest.length - into.index);
        const ownFolder = /^((their|its|his|her) )?(own |separate |new |different )?(sub)?folders?$/i.test(dest);
        dest = dest
          .replace(/^(a|an|the|my|our|their)\s+/i, "")
          .replace(/^(new\s+)?folders?\s+(called|named)\s+/i, "")
          .replace(/^["'“]|["'”]$/g, "")
          .replace(/\s+folders?$/i, "")
          .replace(/^["'“]|["'”]$/g, "")
          .trim();
        if (ownFolder) dest = "";
      }
    }
  }

  if ((m = /\b(everything else|anything else|the rest|everything|all files|anything)\b/.exec(rest))) {
    subject = "Everything";
    used(m);
  }
  if ((m = /\bscreen ?shots?\b/.exec(rest))) {
    when.push({ field: "screenshot", op: "is" });
    subject ||= "Screenshots";
    used(m);
  }
  if ((m = /\b(similar (?:photos|pictures|pics|shots|images)|similar|near[- ]duplicates?|near[- ]identical(?: shots| photos)?|lookalikes?|burst(?: shots| photos)?)\b/.exec(rest))) {
    when.push({ field: "similar", op: "is" });
    subject ||= "Similar shots";
    used(m);
  }
  if ((m = /\b(blurry|blurred|out of focus|out-of-focus|shaky)\b/.exec(rest))) {
    when.push({ field: "blurry", op: "is" });
    subject ||= "Blurry photos";
    used(m);
  }
  if ((m = /\b(duplicates?|dupes|duplicate copies|exact copies)\b/.exec(rest))) {
    when.push({ field: "duplicate", op: "is" });
    subject ||= "Duplicates";
    used(m);
  }
  const kinds: Kind[] = [];
  for (const [re, ks, label] of KIND_WORDS) {
    if ((m = re.exec(rest))) {
      for (const k of ks) if (!kinds.includes(k)) kinds.push(k);
      subject ||= label;
      used(m);
    }
  }
  if (kinds.length) when.push({ field: "kind", op: "is", value: kinds });
  const exts: string[] = [];
  for (const em of [...rest.matchAll(EXT_WORDS)]) {
    exts.push(em[1]);
    if (em[1] === "jpg" || em[1] === "jpeg") exts.push(em[1] === "jpg" ? "jpeg" : "jpg");
    used(em);
  }
  if (exts.length) {
    when.push({ field: "extension", op: "is", value: [...new Set(exts)] });
    subject ||= exts[0].toUpperCase() + " files";
  }
  for (const [re, stem, label] of NAME_SUBJECTS) {
    if ((m = re.exec(rest))) {
      when.push({ field: "name", op: "contains", value: stem });
      subject ||= label;
      used(m);
    }
  }
  if ((m = /\b(?:named|called|with|containing|that (?:say|contain)s?)\s+"([^"]+)"(?:\s+in\s+(?:the|their)\s+names?)?/.exec(rest)) ||
    (m = /\b(?:with|containing)\s+([\p{L}\p{N}_-]+)\s+in\s+(?:the|their)\s+names?\b/u.exec(rest)) ||
    (m = /\bnames?\s+(?:contains?|has|have|with|including)\s+"?([\p{L}\p{N}_ -]+?)"?(?=\s{2}|\s*$)/u.exec(rest))) {
    when.push({ field: "name", op: "contains", value: m[1].trim() });
    used(m);
  }
  if ((m = /\b(?:named|called|names?)\s+(starting|beginning|ending)\s+with\s+"?([\p{L}\p{N}_ .-]+?)"?(?=\s{2}|\s*$)/u.exec(rest)) ||
    (m = /\b(starting|beginning|ending)\s+with\s+"?([\p{L}\p{N}_.-]+)"?/u.exec(rest))) {
    when.push({ field: "name", op: m[1] === "ending" ? "ends-with" : "starts-with", value: m[2].trim() });
    used(m);
  }

  if ((m = /\b(bigger|larger|over|more|above|greater|heavier)(?:\s+than)?\s+(\d+(?:\.\d+)?)\s*(kb|mb|gb|tb|bytes?|k|m|g|b)\b/.exec(rest))) {
    when.push({ field: "size", op: "over", value: Math.round(Number(m[2]) * SIZE_UNIT[m[3]]) });
    used(m);
  }
  if ((m = /\b(smaller|less|under|below|lighter|tinier)(?:\s+than)?\s+(\d+(?:\.\d+)?)\s*(kb|mb|gb|tb|bytes?|k|m|g|b)\b/.exec(rest))) {
    when.push({ field: "size", op: "under", value: Math.round(Number(m[2]) * SIZE_UNIT[m[3]]) });
    used(m);
  }
  if ((m = /\b(longer|over|more)(?:\s+than)?\s+(\d+(?:\.\d+)?)\s*(seconds?|secs?|s|minutes?|mins?|hours?|hrs?|h)\b/.exec(rest))) {
    when.push({ field: "duration", op: "over", value: Number(m[2]) * TIME_UNIT[m[3]] });
    used(m);
  }
  if ((m = /\b(shorter|under|less)(?:\s+than)?\s+(\d+(?:\.\d+)?)\s*(seconds?|secs?|s|minutes?|mins?|hours?|hrs?|h)\b/.exec(rest))) {
    when.push({ field: "duration", op: "under", value: Number(m[2]) * TIME_UNIT[m[3]] });
    used(m);
  }
  if ((m = /\b(?:older than|more than|over)\s+(\d+|a|an|one)\s+(days?|weeks?|months?|years?)(?:\s+old)?\b/.exec(rest))) {
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : 1;
    when.push({ field: "date", op: "older-than", value: n * DAY_UNIT[m[2]] });
    used(m);
  } else if ((m = /\b(?:from|in|within|during)\s+the\s+(?:last|past)\s+(\d+|a|an|one)?\s*(days?|weeks?|months?|years?)\b/.exec(rest)) || (m = /\bnewer than\s+(\d+|a|an|one)\s+(days?|weeks?|months?|years?)\b/.exec(rest))) {
    const n = m[1] && /^\d+$/.test(m[1]) ? Number(m[1]) : 1;
    when.push({ field: "date", op: "newer-than", value: n * DAY_UNIT[m[2]] });
    used(m);
  }
  const monthYear = new RegExp(`\\b(before|after|from|in|taken in|during)\\s+(?:(${MONTHS.join("|")})\\s+)?(\\d{4})(?:-(\\d{2})-(\\d{2}))?\\b`);
  while ((m = monthYear.exec(rest))) {
    const [, word, monthName, yearText, mm, dd] = m;
    const y = Number(yearText);
    const mon = monthName ? MONTHS.indexOf(monthName) + 1 : 0;
    const start = mm ? iso(y, Number(mm), Number(dd)) : iso(y, mon || 1, 1);
    const end = mm ? start : mon ? iso(y, mon, lastDay(y, mon)) : iso(y, 12, 31);
    if (word === "before") when.push({ field: "date", op: "before", value: start });
    else if (word === "after") when.push({ field: "date", op: "after", value: end });
    else {
      const prev = new Date(Date.parse(start + "T12:00:00") - 86_400_000);
      when.push({ field: "date", op: "after", value: iso(prev.getFullYear(), prev.getMonth() + 1, prev.getDate()) });
      const next = new Date(Date.parse(end + "T12:00:00") + 86_400_000);
      when.push({ field: "date", op: "before", value: iso(next.getFullYear(), next.getMonth() + 1, next.getDate()) });
    }
    used(m);
  }
  if ((m = /\b(?:with(?:out)?|has|have|having|no)\s+(?:a\s+)?(?:location|gps|geotags?|place)\b/.exec(rest))) {
    when.push({ field: "location", op: /without|no\b/.test(m[0]) ? "missing" : "has" });
    used(m);
  }
  if ((m = /\b(portrait|vertical|tall)\b/.exec(rest))) {
    when.push({ field: "orientation", op: "is", value: "portrait" });
    used(m);
  } else if ((m = /\b(landscape|horizontal|wide)\b/.exec(rest))) {
    when.push({ field: "orientation", op: "is", value: "landscape" });
    used(m);
  } else if ((m = /\bsquare\b/.exec(rest))) {
    when.push({ field: "orientation", op: "is", value: "square" });
    used(m);
  }
  const tones: Tone[] = [];
  for (const [re, tone] of TONE_WORDS) {
    if ((m = re.exec(rest))) {
      tones.push(tone);
      used(m);
    }
  }
  if (tones.length) {
    when.push({ field: "tone", op: "is", value: tones });
    if (!kinds.length) when.push({ field: "kind", op: "is", value: ["image"] });
    subject ||= TONE_LABEL[tones[0]];
  }
  if ((m = /\b(?:at the top|top level|loose files?|not in (?:a )?(?:sub)?folders?)\b/.exec(rest))) {
    when.push({ field: "folder", op: "top" });
    used(m);
  }

  const label = subject && subject !== "Everything" ? subject : kinds.length ? KIND_LABEL[kinds[0]] : "Files";
  let then: Action;
  if (action === "rename") then = { type: "rename", rename: renamePattern(renameWords) };
  else if (action === "tag") then = { type: "tag", tag: tagName || label };
  else if (action === "flag") then = { type: "flag" };
  else {
    const base = dest || (groupBy && subject === "Everything" ? "" : label);
    const to = [base, groupBy].filter(Boolean).join("/") || "{kind}";
    then = { type: action, to };
  }

  const unknown = [...new Set(rest.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w)))];
  const name = (subject || label) + (groupBy ? ` by ${groupBy.replace(/[{}]/g, "").replace("/month month-name", " and month")}` : "");
  const candidate = { id: makeId(), name: name.slice(0, 80), enabled: true, match: "all", when, then };
  const checked = validateRule(candidate);
  if (!checked.ok) return { sentence: original, rule: null, understood: "", unknown, errors: checked.errors };
  return { sentence: original, rule: checked.value, understood: describeRule(checked.value), unknown, errors: [] };
}

export function readRules(text: string, makeId: () => string): Reading[] {
  return splitSentences(text).map((s) => parseSentence(s, makeId));
}
