import { useMemo, useState } from "react";
import type { MortgageFacts } from "@/lib/plan/facts";
import { type PlanResult, simulatePlan } from "@/lib/plan/simulate";
import type { Scenario } from "@/lib/schemas/scenario";
import { type PlanSettingsState, usePlanSettings } from "./use-plan-settings";

export interface PlanState extends PlanSettingsState {
    /** Fixed for the life of the page, so results do not move under the reader. */
    today: Date;
    result: PlanResult;
}

/** The household's plan settings and the plan they make, for a planner page. */
export function usePlan(scenario: Scenario, facts: MortgageFacts): PlanState {
    const [today] = useState(() => new Date());
    const state = usePlanSettings(scenario, facts);
    const result = useMemo(
        () => simulatePlan(facts, state.settings, today),
        [facts, state.settings, today],
    );
    return { ...state, today, result };
}
