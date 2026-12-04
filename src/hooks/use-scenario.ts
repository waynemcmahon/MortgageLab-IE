import { useMemo } from "react";
import { getMortgageFacts, type MortgageFacts } from "@/lib/plan/facts";
import { parseScenario, type ScenarioParseResult } from "@/lib/scenario/parse";
import type { Scenario } from "@/lib/schemas/scenario";
import {
    SCENARIO_STORAGE_KEY,
    saveStoredScenario,
} from "@/lib/storage/scenario";
import { useStoredValue } from "./use-stored-value";

export type StoredScenario =
    /** Before hydration: storage has not been read yet. */
    | { status: "loading" }
    /** Nothing stored, or what is stored no longer validates. */
    | { status: "locked"; errors?: string[] }
    | {
          status: "ready";
          text: string;
          scenario: Scenario;
          /** `undefined` when the scenario has no products. */
          facts?: MortgageFacts;
      };

/** The scenario stored in this browser, kept in step across islands and tabs. */
export function useStoredScenario(): StoredScenario {
    const text = useStoredValue(SCENARIO_STORAGE_KEY);

    return useMemo((): StoredScenario => {
        if (text === undefined) return { status: "loading" };
        if (text === null) return { status: "locked" };

        const parsed = parseScenario(text);
        if (!parsed.ok) return { status: "locked", errors: parsed.errors };
        return {
            status: "ready",
            text,
            scenario: parsed.scenario,
            facts: getMortgageFacts(parsed.scenario),
        };
    }, [text]);
}

/** Validate scenario JSON and, if it reads, store it for every page. */
export function storeScenario(text: string): ScenarioParseResult {
    const parsed = parseScenario(text);
    if (parsed.ok) saveStoredScenario(text);
    return parsed;
}
