/**
 * Default plan settings, seeded from the scenario so the plan says something
 * sensible before the household has touched a planner.
 */

import {
    calculateClosingCosts,
    calculateReserve,
} from "@/lib/mortgage/purchase-costs";
import type { PlanSettings } from "@/lib/schemas/plan";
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
