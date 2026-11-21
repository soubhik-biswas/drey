import type { ReactNode } from "react";
import { Icon } from "@/components/ui";

const SAFE_URL = /^(https?:\/\/|mailto:|#)/i;

function link(href: string, children: ReactNode, key: string | number) {
  const url = href.trim();
  if (!SAFE_URL.test(url)) return <span key={key}>{children}</span>;
  const outside = !url.startsWith("#");
  return (
    <a key={key} href={url} className="underline" {...(outside ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
      {children}
    </a>
  );
}

const INLINE =
  /(`+)([\s\S]*?[^`])\1(?!`)|!\[([^\]]*)\]\(([^)\s]*)[^)]*\)|\[([^\]]+)\]\(([^)\s]*)[^)]*\)|<(https?:\/\/[^>\s]+)>|(https?:\/\/[^\s<)]+[^\s<).,;:!?'"])|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|~~([\s\S]+?)~~|\*([^\s*][\s\S]*?)\*|(?<![\w])_([^\s_][\s\S]*?)_(?![\w])|( {2,}|\\)\n/g;

export function inline(text: string, keyBase = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const k = `${keyBase}-${n++}`;
    if (m[1])
      out.push(
        <code key={k} className="rounded-xs bg-sunken px-1 py-0.5 font-mono text-[0.9em]">
          {m[2].trim()}
        </code>,
      );
    else if (m[4] !== undefined) out.push(link(m[4], m[3] || m[4], k));
    else if (m[5]) out.push(link(m[6], inline(m[5], k), k));
    else if (m[7]) out.push(link(m[7], m[7], k));
    else if (m[8]) out.push(link(m[8], m[8], k));
    else if (m[9] || m[10])
      out.push(
        <strong key={k} className="font-semibold">
          {inline(m[9] ?? m[10], k)}
        </strong>,
      );
    else if (m[11]) out.push(<del key={k}>{inline(m[11], k)}</del>);
    else if (m[12] || m[13]) out.push(<em key={k}>{inline(m[12] ?? m[13], k)}</em>);
    else if (m[14]) out.push(<br key={k} />);
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([\w+-]*)/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^ {0,3}([-*_])(\s*\1){2,}\s*$/;
const QUOTE = /^ {0,3}>\s?/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const TABLE_SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

const indentOf = (line: string) => line.match(/^\s*/)![0].replace(/\t/g, "    ").length;
const cells = (row: string) =>
  row
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replaceAll("\\|", "|"));

const HEADING_CLASS = ["text-h1", "text-h2", "text-h3", "text-body-lg font-semibold", "text-body font-semibold", "text-small font-semibold"];

function startsBlock(line: string, next?: string) {
  return (
    FENCE.test(line) ||
    HEADING.test(line) ||
    RULE.test(line) ||
    QUOTE.test(line) ||
    ITEM.test(line) ||
    (line.includes("|") && next !== undefined && TABLE_SEP.test(next))
  );
}

function list(lines: string[], key: string): ReactNode {
  const base = indentOf(lines[0]);
  const ordered = /\d/.test(ITEM.exec(lines[0])![2]);
  const start = ordered ? parseInt(ITEM.exec(lines[0])![2], 10) : undefined;
  const items: { text: string; rest: string[] }[] = [];
  for (const line of lines) {
    const m = ITEM.exec(line);
    if (m && indentOf(line) <= base + 1) items.push({ text: m[3], rest: [] });
    else if (items.length) items[items.length - 1].rest.push(line.slice(Math.min(indentOf(line), base + 2)));
  }
  const body = items.map((it, i) => {
    const task = /^\[([ xX])\]\s+(.*)$/.exec(it.text);
    const k = `${key}-${i}`;
    const nested = it.rest.some((l) => l.trim()) ? blocks(it.rest, k) : null;
    if (task) {
      const done = task[1] !== " ";
      return (
        <li key={k} className="list-none">
          <span className="flex items-start gap-2">
            <span
              role="img"
              aria-label={done ? "Done" : "Not done"}
              className={`mt-[3px] grid size-[18px] shrink-0 place-items-center rounded-[5px] border-[1.5px] ${done ? "border-action bg-action text-on-action" : "border-line-strong bg-surface"}`}
            >
              {done && <Icon name="check" size={12} />}
            </span>
            <span className={done ? "text-muted line-through" : undefined}>{inline(task[2], k)}</span>
          </span>
          {nested}
        </li>
      );
    }
    return (
      <li key={k}>
        {inline(it.text, k)}
        {nested}
      </li>
    );
  });
  const allTasks = items.every((it) => /^\[[ xX]\]\s/.test(it.text));
  const cls = `my-2 flex flex-col gap-1 ${allTasks ? "pl-0" : ordered ? "list-decimal pl-6" : "list-disc pl-6"}`;
  return ordered ? (
    <ol key={key} start={start} className={cls}>
      {body}
    </ol>
  ) : (
    <ul key={key} className={cls}>
      {body}
    </ul>
  );
}

export function blocks(lines: string[], key = "b"): ReactNode[] {
  const out: ReactNode[] = [];
  let i = 0;
  let n = 0;
  while (i < lines.length) {
    const line = lines[i];
    const k = `${key}-${n++}`;
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      i++;
      out.push(
        <pre key={k} className="my-3 overflow-x-auto rounded-md bg-sunken px-4 py-3 font-mono text-[13px]/[1.7] text-ink">
          <code>{body.join("\n")}</code>
        </pre>,
      );
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      const level = heading[1].length;
      const Tag = `h${level}` as "h1";
      out.push(
        <Tag key={k} className={`${HEADING_CLASS[level - 1]} mt-5 mb-2 text-ink first:mt-0`}>
          {inline(heading[2], k)}
        </Tag>,
      );
      i++;
      continue;
    }
    if (RULE.test(line)) {
      out.push(<hr key={k} className="my-5 border-0 border-t border-line" />);
      i++;
      continue;
    }
    if (QUOTE.test(line)) {
      const body: string[] = [];
      while (i < lines.length && lines[i].trim() && QUOTE.test(lines[i])) body.push(lines[i++].replace(QUOTE, ""));
      out.push(
        <blockquote key={k} className="my-3 border-l-[3px] border-line-strong pl-4 text-muted">
          {blocks(body, k)}
        </blockquote>,
      );
      continue;
    }
    if (ITEM.test(line)) {
      const body: string[] = [];
      while (i < lines.length) {
        const l = lines[i];
        if (ITEM.test(l) || (l.trim() && indentOf(l) > indentOf(line))) body.push(l);
        else if (!l.trim() && i + 1 < lines.length && (ITEM.test(lines[i + 1]) || indentOf(lines[i + 1]) > indentOf(line))) body.push(l);
        else break;
        i++;
      }
      out.push(list(body, k));
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
      const head = cells(line);
      const align = cells(lines[i + 1]).map((c) => (c.endsWith(":") ? (c.startsWith(":") ? "center" : "right") : "left") as "left");
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) rows.push(cells(lines[i++]));
      out.push(
        <div key={k} className="my-3 overflow-x-auto">
          <table className="w-full border-collapse text-body">
            <thead>
              <tr>
                {head.map((c, j) => (
                  <th key={j} style={{ textAlign: align[j] ?? "left" }} className="border-b border-line-strong px-3 py-2 font-semibold">
                    {inline(c, `${k}-h${j}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri}>
                  {head.map((_, j) => (
                    <td key={j} style={{ textAlign: align[j] ?? "left" }} className="border-b border-line px-3 py-2">
                      {inline(r[j] ?? "", `${k}-${ri}-${j}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !(para.length && startsBlock(lines[i], lines[i + 1]))) para.push(lines[i++]);
    out.push(
      <p key={k} className="my-2">
        {inline(para.join("\n"), k)}
      </p>,
    );
  }
  return out;
}

export function Markdown({ source }: { source: string }) {
  return <div className="text-body-lg/[1.75] break-words text-ink">{blocks(source.split("\n"))}</div>;
}
