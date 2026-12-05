/**
 * Default plan settings, seeded from the scenario so the plan says something
 * sensible before the household has touched a planner.
 */

import {
    calculateClosingCosts,
    calculateReserve,
} from "@/lib/mortgage/purchase-costs";
import { type PlanSettings, PlanSettingsSchema } from "@/lib/schemas/plan";
import type { Scenario } from "@/lib/schemas/scenario";
import { allowanceIsNil, type MortgageFacts } from "./facts";

/**
 * The cash reserve available for the mortgage: `payoff.reserve.amount` when
 * set, otherwise what is left of the cash once the deposit, the closing costs
 * (at the top of their range) and the emergency fund are accounted for.
 */
export function deployableReserve(
    scenario: Scenario,
    facts: MortgageFacts,
): number {
    const set = scenario.payoff.reserve?.amount;
    if (set !== undefined) return set;

    return calculateReserve({
        cashAvailable: scenario.cash.available,
        deposit: facts.propertyPrice - facts.principal,
        closingCosts: calculateClosingCosts(
            facts.propertyPrice,
            scenario.closingCosts,
        ).high,
        releasedAfterClosing: scenario.property.holdback,
        emergencyFund: scenario.cash.emergencyFund,
    }).deployable;
}

/**
 * The plan as the scenario implies it. The first of `payoff.plans`, when
 * there is one, sets the monthly overpayment during the fix (only where the
 * allowance lets anything in) and after it; otherwise the low end of the
 * household's saving capacity is used for both. What is not overpaid during
 * the fix is saved toward the lump sum.
 */
export function defaultPlanSettings(
    scenario: Scenario,
    facts: MortgageFacts,
): PlanSettings {
    const plan = scenario.payoff.plans[0];
    const budget = scenario.cash.monthlySavingCapacityLow;
    const hasFix = facts.fixedMonths > 0;
    const overpayDuringFix =
        hasFix && !allowanceIsNil(facts.allowance)
            ? (plan?.monthlyDuringFix ?? 0)
            : 0;

    return {
        reserve: deployableReserve(scenario, facts),
        monthlySaving: hasFix ? Math.max(0, budget - overpayDuringFix) : 0,
        monthlyOverpaymentDuringFix: overpayDuringFix,
        lumpSum: null,
        monthlyOverpaymentAfterFix: plan?.monthlyAfterFix ?? budget,
        rateAfterFix: facts.followOnRate,
        rateAtTarget: facts.switchTargetRate ?? null,
        lumpSumEffect: "reduceTerm",
        houseValue: { mode: "growth", annualPercent: 0 },
        targetLtvPercent: facts.switchingLtvPercent,
    };
}

/**
 * Settings with `changes` merged in, or `undefined` when the result would not
 * validate - a half-typed rate of 0, say. Stored settings that fail validation
 * load as the defaults, so an invalid change must never be saved.
 */
export function mergePlanSettings(
    settings: PlanSettings,
    changes: Partial<PlanSettings>,
): PlanSettings | undefined {
    const parsed = PlanSettingsSchema.safeParse({ ...settings, ...changes });
    return parsed.success ? parsed.data : undefined;
}

const same = (a: unknown, b: unknown): boolean =>
    typeof a === "number" && typeof b === "number"
        ? Math.abs(a - b) < 1e-6
        : a !== null &&
            b !== null &&
            typeof a === "object" &&
            typeof b === "object"
          ? Object.keys({ ...a, ...b }).every((key) =>
                same(
                    (a as Record<string, unknown>)[key],
                    (b as Record<string, unknown>)[key],
                ),
            )
          : a === b;

/** Whether two plans are the same plan, ignoring floating-point noise. */
export function samePlanSettings(a: PlanSettings, b: PlanSettings): boolean {
    return same(a, b);
}
