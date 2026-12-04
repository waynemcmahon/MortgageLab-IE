import { type Scenario, ScenarioSchema } from "@/lib/schemas/scenario";

export type ScenarioParseResult =
    | { ok: true; scenario: Scenario }
    | { ok: false; errors: string[] };

/**
 * Parse and validate scenario JSON, or say what is wrong with it. Never
 * throws. Kept apart from `load.ts` so pages that do not show the report do
 * not bundle the report builder.
 */
export function parseScenario(text: string): ScenarioParseResult {
    let raw: unknown;
    try {
        raw = JSON.parse(text);
    } catch (error) {
        return {
            ok: false,
            errors: [
                `Not valid JSON: ${error instanceof Error ? error.message : "could not be parsed"}`,
            ],
        };
    }

    const parsed = ScenarioSchema.safeParse(raw);
    if (!parsed.success) {
        return {
            ok: false,
            errors: parsed.error.issues.map(
                (issue) =>
                    `${issue.path.join(".") || "(root)"}: ${issue.message}`,
            ),
        };
    }

    return { ok: true, scenario: parsed.data };
}
