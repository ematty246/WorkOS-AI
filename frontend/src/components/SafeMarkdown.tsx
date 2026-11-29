import type { ReactNode } from "react";

/**
 * Minimal Markdown renderer that builds React elements only. It never uses
 * dangerouslySetInnerHTML, never creates links or images, and ignores raw HTML,
 * so model output cannot inject markup or scripts.
 * Supports: paragraphs, #-headings, bullet/numbered lists, tables, **bold**, `code`.
 */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).map((part, index) => {
    if (part.length > 4 && part.startsWith("**") && part.endsWith("**"))
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.length > 2 && part.startsWith("`") && part.endsWith("`"))
      return <code key={index}>{part.slice(1, -1)}</code>;
    return part;
  });
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());

const isDivider = (line: string) =>
  /^\|?[\s:|-]+\|?$/.test(line.trim()) && line.includes("-");

export default function SafeMarkdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let paragraph: string[] = [];
  let items: string[] = [];
  let ordered = false;
  let rows: string[][] = [];

  const flush = () => {
    if (paragraph.length) {
      blocks.push(<p key={blocks.length}>{inline(paragraph.join(" "))}</p>);
      paragraph = [];
    }
    if (items.length) {
      const entries = items.map((item, i) => <li key={i}>{inline(item)}</li>);
      blocks.push(
        ordered ? (
          <ol key={blocks.length}>{entries}</ol>
        ) : (
          <ul key={blocks.length}>{entries}</ul>
        ),
      );
      items = [];
    }
    if (rows.length) {
      const head = rows[0] ?? [];
      const body = rows.slice(1);
      blocks.push(
        <div className="ai-table" key={blocks.length}>
          <table>
            <thead>
              <tr>
                {head.map((cell, i) => (
                  <th key={i}>{inline(cell)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, i) => (
                    <td key={i}>{inline(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      rows = [];
    }
  };

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    const heading = /^#{1,4}\s+(.+)$/.exec(line);
    if (heading) {
      flush();
      blocks.push(<h4 key={blocks.length}>{inline(heading[1] ?? "")}</h4>);
      continue;
    }
    if (line.startsWith("|")) {
      if (paragraph.length || items.length) flush();
      if (!isDivider(line)) rows.push(cells(line));
      continue;
    }
    const bullet = /^[-*•]\s+(.+)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.+)$/.exec(line);
    if (bullet || numbered) {
      if (
        paragraph.length ||
        rows.length ||
        (items.length > 0 && ordered !== Boolean(numbered))
      )
        flush();
      ordered = Boolean(numbered);
      items.push((bullet ?? numbered)?.[1] ?? "");
      continue;
    }
    if (items.length || rows.length) flush();
    paragraph.push(line);
  }
  flush();
  return <div className="ai-md">{blocks}</div>;
}