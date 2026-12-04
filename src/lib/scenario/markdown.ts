/**
 * A small markdown parser for the scenario report.
 *
 * It covers exactly what the report emits - headings, tables, lists, quotes,
 * rules and bold/italic/code - and returns plain data rather than HTML, so the
 * page renders it as React elements and nothing from a scenario file is ever
 * injected as markup.
 */

export type Inline =
    | { type: "text"; text: string }
    | { type: "strong"; text: string }
    | { type: "em"; text: string }
    | { type: "code"; text: string };

export type Block =
    | { type: "heading"; level: 1 | 2 | 3 | 4; text: string; inline: Inline[] }
    | { type: "paragraph"; inline: Inline[] }
    | { type: "table"; header: Inline[][]; rows: Inline[][][] }
    | { type: "list"; items: Inline[][] }
    | { type: "quote"; inline: Inline[] }
    | { type: "rule" };

const INLINE_PATTERN =
    /(\*\*[^*]+\*\*|`[^`]+`|(?<![\w\\*])\*[^*\s][^*]*\*(?!\w)|(?<![\w])_[^_\s][^_]*_(?![\w]))/g;

/** Parse bold, italic and code spans. Everything else is literal text. */
export function parseInline(source: string): Inline[] {
    const parts: Inline[] = [];
    const pushText = (text: string) => {
        const literal = text.replace(/\\\*/g, "*");
        if (literal) parts.push({ type: "text", text: literal });
    };

    let last = 0;
    for (const match of source.matchAll(INLINE_PATTERN)) {
        const token = match[0];
        const index = match.index ?? 0;
        pushText(source.slice(last, index));

        if (token.startsWith("**")) {
            parts.push({ type: "strong", text: token.slice(2, -2) });
        } else if (token.startsWith("`")) {
            parts.push({ type: "code", text: token.slice(1, -1) });
        } else {
            parts.push({ type: "em", text: token.slice(1, -1) });
        }

        last = index + token.length;
    }
    pushText(source.slice(last));

    return parts;
}

/** The text of an inline run with its formatting stripped. */
export function plainText(inline: Inline[]): string {
    return inline.map((part) => part.text).join("");
}

const splitRow = (line: string): string[] =>
    line
        .trim()
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((cell) => cell.trim());

const isTableRow = (line: string) => line.trim().startsWith("|");
const isSeparatorRow = (line: string) =>
    isTableRow(line) &&
    splitRow(line).every((cell) => /^:?-{3,}:?$/.test(cell));

/** Parse a report into blocks. */
export function parseMarkdown(source: string): Block[] {
    const lines = source.split("\n");
    const blocks: Block[] = [];
    let index = 0;

    while (index < lines.length) {
        const line = lines[index];
        const trimmed = line.trim();

        if (trimmed === "") {
            index++;
            continue;
        }

        const heading = /^(#{1,4})\s+(.*)$/.exec(trimmed);
        if (heading) {
            const inline = parseInline(heading[2]);
            blocks.push({
                type: "heading",
                level: heading[1].length as 1 | 2 | 3 | 4,
                text: plainText(inline),
                inline,
            });
            index++;
            continue;
        }

        if (/^-{3,}$/.test(trimmed)) {
            blocks.push({ type: "rule" });
            index++;
            continue;
        }

        if (isTableRow(line) && isSeparatorRow(lines[index + 1] ?? "")) {
            const header = splitRow(line).map(parseInline);
            const rows: Inline[][][] = [];
            index += 2;
            while (index < lines.length && isTableRow(lines[index])) {
                rows.push(splitRow(lines[index]).map(parseInline));
                index++;
            }
            blocks.push({ type: "table", header, rows });
            continue;
        }

        if (trimmed.startsWith("- ")) {
            const items: Inline[][] = [];
            while (
                index < lines.length &&
                lines[index].trim().startsWith("- ")
            ) {
                items.push(parseInline(lines[index].trim().slice(2)));
                index++;
            }
            blocks.push({ type: "list", items });
            continue;
        }

        if (trimmed.startsWith(">")) {
            const quoted: string[] = [];
            while (
                index < lines.length &&
                lines[index].trim().startsWith(">")
            ) {
                quoted.push(lines[index].trim().replace(/^>\s?/, ""));
                index++;
            }
            blocks.push({
                type: "quote",
                inline: parseInline(quoted.join(" ")),
            });
            continue;
        }

        blocks.push({ type: "paragraph", inline: parseInline(trimmed) });
        index++;
    }

    return blocks;
}

/** A URL-safe id for a heading, for in-page links. */
export function slugify(text: string): string {
    return text
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}
