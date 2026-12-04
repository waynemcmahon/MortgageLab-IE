#!/usr/bin/env bun

/**
 * Turn a scenario file into a mortgage strategy report.
 *
 *   bun run scenario scenarios/my-house.local.json
 *   bun run scenario scenarios/my-house.local.json --out report.md
 *
 * Scenario files carry real personal financial data - see scenarios/README.md
 * for how they are kept out of version control.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { buildReport } from "@/lib/scenario/report";
import { ScenarioSchema } from "@/lib/schemas/scenario";

const REPORTS_DIR = join(import.meta.dir, "../../scenarios/reports");

async function main(): Promise<void> {
    const [path, ...rest] = process.argv.slice(2);

    if (!path) {
        console.error(
            "Usage: bun run scenario <scenario.local.json> [--out <file.md>]",
        );
        process.exit(1);
    }

    const outFlag = rest.indexOf("--out");
    const raw = await readFile(path, "utf-8");
    const parsed = ScenarioSchema.safeParse(JSON.parse(raw));

    if (!parsed.success) {
        console.error(`Invalid scenario file: ${path}\n`);
        for (const issue of parsed.error.issues) {
            console.error(
                `  ${issue.path.join(".") || "(root)"}: ${issue.message}`,
            );
        }
        process.exit(1);
    }

    const report = buildReport(parsed.data);

    await mkdir(REPORTS_DIR, { recursive: true });
    const outPath =
        outFlag >= 0 && rest[outFlag + 1]
            ? (rest[outFlag + 1] as string)
            : join(
                  REPORTS_DIR,
                  `${basename(path).replace(/\.local\.json$|\.json$/, "")}-${new Date()
                      .toISOString()
                      .slice(0, 10)}.md`,
              );

    await writeFile(outPath, report, "utf-8");
    console.log(`Report written to ${outPath}`);
}

main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
});
