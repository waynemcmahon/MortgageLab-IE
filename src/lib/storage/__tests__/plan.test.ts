import { beforeEach, describe, expect, it } from "vitest";
import type { PlanSettings } from "@/lib/schemas/plan";
import {
    clearPlanSettings,
    loadPlanSettings,
    PLAN_STORAGE_KEY,
    savePlanSettings,
} from "../plan";

const defaults: PlanSettings = {
    reserve: 10_000,
    monthlySaving: 500,
    monthlyOverpaymentDuringFix: 0,
    lumpSum: null,
    monthlyOverpaymentAfterFix: 200,
    rateAfterFix: 4,
    rateAtTarget: null,
    lumpSumEffect: "reduceTerm",
    houseValue: { mode: "growth", annualPercent: 0 },
    targetLtvPercent: 80,
};

describe("plan settings storage", () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it("returns the defaults when nothing is stored", () => {
        expect(loadPlanSettings(defaults)).toBe(defaults);
    });

    it("round-trips saved settings", () => {
        const changed = {
            ...defaults,
            lumpSum: 12_000,
            targetLtvPercent: null,
        };
        savePlanSettings(changed);
        expect(loadPlanSettings(defaults)).toEqual(changed);
    });

    it("falls back to the defaults for another version", () => {
        localStorage.setItem(
            PLAN_STORAGE_KEY,
            JSON.stringify({ v: 0, settings: { ...defaults, reserve: 1 } }),
        );
        expect(loadPlanSettings(defaults)).toBe(defaults);
    });

    it("falls back to the defaults for malformed JSON", () => {
        localStorage.setItem(PLAN_STORAGE_KEY, "{not json");
        expect(loadPlanSettings(defaults)).toBe(defaults);
    });

    it("falls back to the defaults for settings that do not validate", () => {
        localStorage.setItem(
            PLAN_STORAGE_KEY,
            JSON.stringify({ v: 1, settings: { ...defaults, reserve: -5 } }),
        );
        expect(loadPlanSettings(defaults)).toBe(defaults);

        localStorage.setItem(
            PLAN_STORAGE_KEY,
            JSON.stringify({ v: 1, settings: { reserve: 5 } }),
        );
        expect(loadPlanSettings(defaults)).toBe(defaults);
    });

    it("clears the settings", () => {
        savePlanSettings({ ...defaults, reserve: 1 });
        clearPlanSettings();
        expect(localStorage.getItem(PLAN_STORAGE_KEY)).toBeNull();
        expect(loadPlanSettings(defaults)).toBe(defaults);
    });
});
