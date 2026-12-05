/**
 * Named ways to pay the mortgage off, run through the same simulation so they
 * can be compared side by side.
 */

import type { PlanSettings } from "@/lib/schemas/plan";
import { allowanceIsNil, type MortgageFacts } from "./facts";
import { samePlanSettings } from "./settings";
import { type PlanResult, simulatePlan } from "./simulate";

/** The money each strategy may use. */
export interface StrategyBudget {
    /** Cash available now. */
    reserve: number;
    /** Each month for the rest of the fix. */
    monthlyDuringFix: number;
    /** Each month after the fix. */
    monthlyAfterFix: number;
}

export type StrategyId =
    | "nothing"
    | "reserve-lump"
    | "save-and-lump"
    | "overpay-during-fix"
    | "lump-then-overpay"
    | "target-then-overpay";

export interface Strategy {
    id: StrategyId;
    label: string;
    description: string;
    settings: PlanSettings;
    result: PlanResult;
}

export interface StrategyComparison {
    strategies: Strategy[];
    /** The strategy with the least total interest. */
    bestId: StrategyId;
}

const CENT = 0.005;

/**
 * Two strategies are the same plan when their settings match, or when they
 * use the money identically: the same lump sum paid in, the same cash kept,
 * the same overpayments, and so the same payoff and interest. The second
 * test catches settings that differ only in form, such as a reserve of 0
 * paid in "in full" against a lump sum of 0.
 */
function samePlan(a: Strategy, b: Strategy): boolean {
    if (samePlanSettings(a.settings, b.settings)) return true;
    const x = a.result;
    const y = b.result;
    return (
        x.payoffMonth === y.payoffMonth &&
        Math.abs(x.totalInterest - y.totalInterest) < CENT &&
        Math.abs(x.lumpSumApplied - y.lumpSumApplied) < CENT &&
        Math.abs(x.cashAfterLump - y.cashAfterLump) < CENT &&
        Math.abs(x.totalOverpaid - y.totalOverpaid) < CENT
    );
}

/** The budget a plan's settings already spend. */
export function budgetFromSettings(settings: PlanSettings): StrategyBudget {
    return {
        reserve: settings.reserve,
        monthlyDuringFix:
            settings.monthlySaving + settings.monthlyOverpaymentDuringFix,
        monthlyAfterFix: settings.monthlyOverpaymentAfterFix,
    };
}

/**
 * A handful of strategies for one budget. Each inherits the rates, house
 * value, LTV target and lump-sum effect from `base`, so only the use of the
 * money differs.
 *
 * Paying in during the fix is offered only when the allowance lets something
 * in and some of the fix is left; the LTV-target variant only when a target
 * is set and reaching it leaves cash over. A strategy that comes out as the
 * same plan as a simpler one before it (`samePlan()`) is left out, so no two
 * cards show one plan; "Do nothing", first, always stays as the reference.
 */
export function compareStrategies(
    facts: MortgageFacts,
    base: PlanSettings,
    budget: StrategyBudget,
    today: Date,
): StrategyComparison {
    const run = (
        id: StrategyId,
        label: string,
        description: string,
        overrides: Partial<PlanSettings>,
    ): Strategy => {
        const settings: PlanSettings = {
            ...base,
            reserve: budget.reserve,
            monthlySaving: 0,
            monthlyOverpaymentDuringFix: 0,
            lumpSum: null,
            monthlyOverpaymentAfterFix: 0,
            ...overrides,
        };
        return {
            id,
            label,
            description,
            settings,
            result: simulatePlan(facts, settings, today),
        };
    };

    const strategies = [
        run(
            "nothing",
            "Do nothing",
            "Pay the scheduled repayments and keep the reserve as cash.",
            { reserve: 0, lumpSum: 0 },
        ),
        run(
            "reserve-lump",
            "Reserve as a lump sum",
            "Pay the reserve in when the fix ends.",
            {},
        ),
        run(
            "save-and-lump",
            "Save, then one lump sum",
            "Save every month of the fix and pay the reserve and the savings in when it ends.",
            { monthlySaving: budget.monthlyDuringFix },
        ),
    ];

    const lumpThenOverpay = run(
        "lump-then-overpay",
        "Lump sum, then overpay",
        "Save during the fix, pay it all in when it ends, then overpay every month.",
        {
            monthlySaving: budget.monthlyDuringFix,
            monthlyOverpaymentAfterFix: budget.monthlyAfterFix,
        },
    );
    strategies.push(lumpThenOverpay);

    const fixLeft = lumpThenOverpay.result.savingMonths > 0;
    if (fixLeft && !allowanceIsNil(facts.allowance)) {
        strategies.push(
            run(
                "overpay-during-fix",
                "Overpay during the fix",
                "Pay in every month of the fix as far as the allowance lets it, lump sum the rest when it ends, then overpay.",
                {
                    monthlyOverpaymentDuringFix: budget.monthlyDuringFix,
                    monthlyOverpaymentAfterFix: budget.monthlyAfterFix,
                },
            ),
        );
    }

    const target = lumpThenOverpay.result.ltvTarget;
    const cash = lumpThenOverpay.result.cashAtRefix;
    if (target && target.requiredLumpSum < cash - 0.5) {
        strategies.push(
            run(
                "target-then-overpay",
                `Reach ${target.targetLtvPercent}% LTV, keep the rest`,
                `Pay in just enough to reach ${target.targetLtvPercent}% LTV when the fix ends, keep the rest as cash, then overpay every month.`,
                {
                    monthlySaving: budget.monthlyDuringFix,
                    lumpSum: target.requiredLumpSum,
                    monthlyOverpaymentAfterFix: budget.monthlyAfterFix,
                },
            ),
        );
    }

    // Strategies are listed simplest first, so a later one that turns out to
    // be an earlier one under this budget is the one dropped.
    const distinct = strategies.filter(
        (strategy, i) =>
            !strategies
                .slice(0, i)
                .some((earlier) => samePlan(earlier, strategy)),
    );

    const best = distinct.reduce((a, b) =>
        b.result.totalInterest < a.result.totalInterest - 0.5 ? b : a,
    );

    return { strategies: distinct, bestId: best.id };
}
