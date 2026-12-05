import { useCallback, useMemo } from "react";
import type { MortgageFacts } from "@/lib/plan/facts";
import { defaultPlanSettings, mergePlanSettings } from "@/lib/plan/settings";
import type { PlanSettings } from "@/lib/schemas/plan";
import type { Scenario } from "@/lib/schemas/scenario";
import {
    clearPlanSettings,
    PLAN_STORAGE_KEY,
    parsePlanSettings,
    savePlanSettings,
} from "@/lib/storage/plan";
import { useStoredValue } from "./use-stored-value";

export interface PlanSettingsState {
    settings: PlanSettings;
    defaults: PlanSettings;
    /** True when no settings are stored, so the defaults are in force. */
    isDefault: boolean;
    /** Merge changes into the stored settings; changes that would not validate are ignored. */
    update: (changes: Partial<PlanSettings>) => void;
    /** Go back to the scenario's defaults. */
    reset: () => void;
}

/**
 * The household's plan settings, stored in this browser and shared by every
 * page: the defaults come from the scenario until something is changed.
 */
export function usePlanSettings(
    scenario: Scenario,
    facts: MortgageFacts,
): PlanSettingsState {
    const raw = useStoredValue(PLAN_STORAGE_KEY) ?? null;
    const defaults = useMemo(
        () => defaultPlanSettings(scenario, facts),
        [scenario, facts],
    );
    const settings = useMemo(
        () => parsePlanSettings(raw, defaults),
        [raw, defaults],
    );

    const update = useCallback(
        (changes: Partial<PlanSettings>) => {
            const next = mergePlanSettings(settings, changes);
            if (next) savePlanSettings(next);
        },
        [settings],
    );

    return {
        settings,
        defaults,
        isDefault: settings === defaults,
        update,
        reset: clearPlanSettings,
    };
}
