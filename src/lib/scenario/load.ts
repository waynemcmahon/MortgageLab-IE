import type { Scenario } from "@/lib/schemas/scenario";
import { parseScenario } from "./parse";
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
    const parsed = parseScenario(text);
    if (!parsed.ok) return parsed;

    try {
        return {
            ok: true,
            scenario: parsed.scenario,
            report: buildReport(parsed.scenario),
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
