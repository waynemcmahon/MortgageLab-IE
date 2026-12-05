import { Fragment } from "react";
import {
    type Block,
    type Inline,
    parseMarkdown,
    slugify,
} from "@/lib/scenario/markdown";

function InlineRun({ parts }: { parts: Inline[] }) {
    return (
        <>
            {parts.map((part, index) => {
                const key = index;
                switch (part.type) {
                    case "strong":
                        return (
                            <strong key={key} className="font-semibold">
                                {part.text}
                            </strong>
                        );
                    case "em":
                        return <em key={key}>{part.text}</em>;
                    case "code":
                        return (
                            <code
                                key={key}
                                className="rounded bg-muted px-1 py-0.5 text-[0.9em]"
                            >
                                {part.text}
                            </code>
                        );
                    default:
                        return <Fragment key={key}>{part.text}</Fragment>;
                }
            })}
        </>
    );
}

function BlockView({ block }: { block: Block }) {
    switch (block.type) {
        case "heading": {
            if (block.level === 1) {
                return (
                    <h2 className="text-2xl font-bold tracking-tight">
                        <InlineRun parts={block.inline} />
                    </h2>
                );
            }
            if (block.level === 2) {
                return (
                    <h3
                        id={slugify(block.text)}
                        className="mt-10 scroll-mt-20 border-t pt-6 text-xl font-semibold tracking-tight"
                    >
                        <InlineRun parts={block.inline} />
                    </h3>
                );
            }
            return (
                <h4 className="mt-6 text-base font-semibold">
                    <InlineRun parts={block.inline} />
                </h4>
            );
        }
        case "paragraph":
            return (
                <p className="leading-relaxed">
                    <InlineRun parts={block.inline} />
                </p>
            );
        case "quote":
            return (
                <blockquote className="border-l-2 pl-4 text-sm text-muted-foreground">
                    <InlineRun parts={block.inline} />
                </blockquote>
            );
        case "list":
            return (
                <ul className="list-disc space-y-2 pl-5 leading-relaxed">
                    {block.items.map((item, index) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: static parse output, never reordered
                        <li key={index}>
                            <InlineRun parts={item} />
                        </li>
                    ))}
                </ul>
            );
        case "rule":
            return <hr />;
        case "table":
            return (
                <div className="relative overflow-x-auto rounded-md border">
                    <table className="w-full text-sm">
                        <thead className="bg-muted/50 text-left">
                            <tr>
                                {block.header.map((cell, index) => (
                                    <th
                                        // biome-ignore lint/suspicious/noArrayIndexKey: static parse output, never reordered
                                        key={index}
                                        className="px-3 py-2 font-medium align-bottom"
                                    >
                                        <InlineRun parts={cell} />
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {block.rows.map((row, rowIndex) => (
                                // biome-ignore lint/suspicious/noArrayIndexKey: static parse output, never reordered
                                <tr key={rowIndex} className="border-t">
                                    {row.map((cell, index) => (
                                        <td
                                            // biome-ignore lint/suspicious/noArrayIndexKey: static parse output, never reordered
                                            key={index}
                                            className="px-3 py-2 align-top tabular-nums"
                                        >
                                            <InlineRun parts={cell} />
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            );
    }
}

/** Renders a scenario report from its markdown source. */
export function ReportView({ markdown }: { markdown: string }) {
    const blocks = parseMarkdown(markdown);
    const sections = blocks.filter(
        (block): block is Extract<Block, { type: "heading" }> =>
            block.type === "heading" && block.level === 2,
    );

    return (
        <div className="space-y-4">
            {sections.length > 1 && (
                <nav
                    aria-label="Report sections"
                    className="rounded-md border bg-muted/30 p-4"
                >
                    <p className="mb-2 text-sm font-medium">In this report</p>
                    <ol className="grid gap-1 text-sm sm:grid-cols-2">
                        {sections.map((section) => (
                            <li key={section.text}>
                                <a
                                    href={`#${slugify(section.text)}`}
                                    className="text-primary hover:underline"
                                >
                                    {section.text}
                                </a>
                            </li>
                        ))}
                    </ol>
                </nav>
            )}
            {blocks.map((block, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: static parse output, never reordered
                <BlockView key={index} block={block} />
            ))}
        </div>
    );
}
