import { type Scenario, ScenarioSchema } from "@/lib/schemas/scenario";
import { buildReport } from "./report";

export type ScenarioLoadResult =
    | { ok: true; scenario: Scenario; report: string }
    | { ok: false; errors: string[] };

/**
 * Parse scenario JSON and build its report, or say what is wrong with it.
 *
 * Never throws: a bad file is the normal case for something pasted or picked
 * by hand, and a misleading report is worse than a clear error.
 */
export function loadScenario(text: string): ScenarioLoadResult {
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

    try {
        return {
            ok: true,
            scenario: parsed.data,
            report: buildReport(parsed.data),
        };
    } catch (error) {
        return {
            ok: false,
            errors: [
                error instanceof Error
                    ? error.message
                    : "The report could not be built.",
            ],
        };
    }
}
