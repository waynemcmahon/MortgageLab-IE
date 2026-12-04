import { describe, expect, it } from "vitest";
import { loadScenario } from "@/lib/scenario/load";
import {
    parseInline,
    parseMarkdown,
    plainText,
    slugify,
} from "@/lib/scenario/markdown";
import example from "../../../../scenarios/example.json";

describe("parseInline", () => {
    it("leaves plain text alone", () => {
        expect(parseInline("Loan of €300,000")).toEqual([
            { type: "text", text: "Loan of €300,000" },
        ]);
    });

    it("picks out bold, italic and code", () => {
        expect(parseInline("a **b** c *d* e `f` _g_")).toEqual([
            { type: "text", text: "a " },
            { type: "strong", text: "b" },
            { type: "text", text: " c " },
            { type: "em", text: "d" },
            { type: "text", text: " e " },
            { type: "code", text: "f" },
            { type: "text", text: " " },
            { type: "em", text: "g" },
        ]);
    });

    it("treats an escaped asterisk as a literal one", () => {
        expect(plainText(parseInline("\\* Past the fix"))).toBe(
            "* Past the fix",
        );
    });

    it("does not read a footnote marker as italics", () => {
        expect(parseInline("Year 5 *")).toEqual([
            { type: "text", text: "Year 5 *" },
        ]);
    });

    it("keeps underscores inside identifiers", () => {
        expect(parseInline("see some_file_name here")).toEqual([
            { type: "text", text: "see some_file_name here" },
        ]);
    });

    it("never produces markup from angle brackets", () => {
        const parts = parseInline("<script>alert(1)</script>");

        expect(parts).toEqual([
            { type: "text", text: "<script>alert(1)</script>" },
        ]);
    });
});

describe("parseMarkdown", () => {
    it("parses headings with their level", () => {
        const blocks = parseMarkdown("# Title\n\n## 1. Section\n\n### Sub");

        expect(blocks.map((b) => b.type === "heading" && b.level)).toEqual([
            1, 2, 3,
        ]);
    });

    it("parses a table into header and rows", () => {
        const [table] = parseMarkdown(
            "| A | B |\n| --- | --- |\n| 1 | **2** |\n| 3 | 4 |",
        );

        expect(table.type).toBe("table");
        if (table.type !== "table") return;
        expect(table.header.map(plainText)).toEqual(["A", "B"]);
        expect(table.rows).toHaveLength(2);
        expect(table.rows[0][1]).toEqual([{ type: "strong", text: "2" }]);
    });

    it("keeps an empty leading header cell", () => {
        const [table] = parseMarkdown(
            "|  | Amount |\n| --- | --- |\n| x | 1 |",
        );

        if (table.type !== "table") throw new Error("expected a table");
        expect(table.header.map(plainText)).toEqual(["", "Amount"]);
    });

    it("groups consecutive list items", () => {
        const [list] = parseMarkdown("- one\n- two\n\nafter");

        expect(list).toMatchObject({ type: "list" });
        if (list.type === "list") expect(list.items).toHaveLength(2);
    });

    it("parses quotes and rules", () => {
        const blocks = parseMarkdown("> careful\n\n---\n\ntext");

        expect(blocks.map((b) => b.type)).toEqual([
            "quote",
            "rule",
            "paragraph",
        ]);
    });

    it("skips blank lines", () => {
        expect(parseMarkdown("\n\n\n")).toEqual([]);
    });
});

describe("slugify", () => {
    it("makes a URL-safe id", () => {
        expect(slugify("5. Paying it off: whole plans, start to finish")).toBe(
            "5-paying-it-off-whole-plans-start-to-finish",
        );
    });
});

describe("loadScenario", () => {
    it("builds a report from a valid scenario", () => {
        const result = loadScenario(JSON.stringify(example));

        expect(result.ok).toBe(true);
        if (result.ok) expect(result.report).toContain("## 1. ");
    });

    it("produces a report the parser reads into sections and tables", () => {
        const result = loadScenario(JSON.stringify(example));
        if (!result.ok) throw new Error("example should load");
        const blocks = parseMarkdown(result.report);

        expect(blocks.filter((b) => b.type === "table").length).toBeGreaterThan(
            5,
        );
        expect(
            blocks.filter((b) => b.type === "heading" && b.level === 2).length,
        ).toBeGreaterThan(5);
    });

    it("reports invalid JSON without throwing", () => {
        const result = loadScenario("{ not json");

        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.errors[0]).toContain("Not valid JSON");
    });

    it("names the fields that are missing", () => {
        const result = loadScenario(JSON.stringify({ label: "x" }));

        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.errors.some((e) => e.startsWith("property"))).toBe(
                true,
            );
        }
    });
});
