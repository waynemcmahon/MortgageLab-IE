/**
 * The day the fix ends: when it is, the loan to value then, what reaching the
 * LTV target takes and is worth, the rate on the refix, and whether the lump
 * sum shortens the term or lowers the payment.
 *
 * Every figure comes from `simulatePlan()`, so it agrees with the plan shown
 * everywhere else.
 */

import { ltvPercent } from "@/lib/mortgage/overpayment-strategy";
import type { PlanSettings } from "@/lib/schemas/plan";
import type { YearMonth } from "./dates";
import { dateForMonth, type MortgageFacts, monthsElapsed } from "./facts";
import {
    assessLtvTarget,
    houseValueAt,
    type LtvTargetAssessment,
    type PlanResult,
    simulatePlan,
} from "./simulate";

export type RefixTiming =
    | { status: "no-fix" }
    | {
          /** `undated`: no drawdown date, so the refix is "year N". */
          status: "ahead" | "ended" | "undated";
          month: number;
          date?: YearMonth;
          /** Whole months from today; 0 once it has passed or when undated. */
          monthsToGo: number;
      };

/** When the fix ends, and how long until it does. */
export function refixTiming(facts: MortgageFacts, today: Date): RefixTiming {
    if (facts.fixedMonths <= 0) return { status: "no-fix" };

    const month = facts.fixedMonths;
    const elapsed = monthsElapsed(facts, today);
    const date = dateForMonth(facts, month);
    if (elapsed === undefined) {
        return { status: "undated", month, date, monthsToGo: 0 };
    }
    const monthsToGo = Math.max(0, month - elapsed);
    return {
        status: monthsToGo > 0 ? "ahead" : "ended",
        month,
        date,
        monthsToGo,
    };
}

/**
 * How far the LTV has come from where it started toward the target, from 0
 * (no closer) to 1 (there).
 */
export function ltvTargetProgress(
    startLtvPercent: number,
    ltvPercentNow: number,
    targetLtvPercent: number,
): number {
    if (startLtvPercent <= targetLtvPercent) return 1;
    const progress =
        (startLtvPercent - ltvPercentNow) /
        (startLtvPercent - targetLtvPercent);
    return Math.min(1, Math.max(0, progress));
}

export interface HouseGrowthRow {
    annualPercent: number;
    houseValue: number;
    ltvBefore: number;
    ltvAfter: number;
    /** `undefined` with no LTV target. */
    target?: LtvTargetAssessment;
}

/**
 * The plan's LTV at the refix under different house price growth, from the
 * purchase price. Only the valuation moves: the balance at the refix does
 * not depend on it.
 */
export function ltvByHouseGrowth(
    facts: MortgageFacts,
    plan: PlanResult,
    targetLtvPercent: number | null,
    growthRates: number[] = [0, 1, 2, 3, 4],
): HouseGrowthRow[] {
    return growthRates.map((annualPercent) => {
        const houseValue = houseValueAt(
            facts,
            { mode: "growth", annualPercent },
            plan.refixMonth,
        );
        return {
            annualPercent,
            houseValue,
            ltvBefore: ltvPercent(plan.balanceAtRefixBefore, houseValue),
            ltvAfter: ltvPercent(plan.balanceAtRefixAfter, houseValue),
            target: assessLtvTarget(
                { ...plan, houseValueAtRefix: houseValue },
                targetLtvPercent,
            ),
        };
    });
}

export interface RefixRateRow {
    rate: number;
    /** The rate the settings assume after the fix. */
    isAssumed: boolean;
    paymentAfterRefix: number;
    totalInterest: number;
    payoffMonth: number;
    /** Against the assumed rate: positive when this rate costs more. */
    paymentDifference: number;
    interestDifference: number;
}

/**
 * The current plan at each candidate refix rate, taken as the rate the
 * household actually gets: the target rate is switched off for the table, so
 * each row is that rate and nothing else. The assumed rate is always
 * included; rows are in ascending order without duplicates.
 */
export function compareRefixRates(
    facts: MortgageFacts,
    settings: PlanSettings,
    today: Date,
    candidateRates: number[],
): RefixRateRow[] {
    const rates = [...new Set([...candidateRates, settings.rateAfterFix])].sort(
        (a, b) => a - b,
    );
    const runs = rates.map((rate) => ({
        rate,
        result: simulatePlan(
            facts,
            { ...settings, rateAfterFix: rate, rateAtTarget: null },
            today,
        ),
    }));
    const assumed = runs.find((run) => run.rate === settings.rateAfterFix);
    if (!assumed) throw new Error("The assumed rate is always compared");

    return runs.map(({ rate, result }) => ({
        rate,
        isAssumed: rate === settings.rateAfterFix,
        paymentAfterRefix: result.paymentAfterRefix,
        totalInterest: result.totalInterest,
        payoffMonth: result.payoffMonth,
        paymentDifference:
            result.paymentAfterRefix - assumed.result.paymentAfterRefix,
        interestDifference: result.totalInterest - assumed.result.totalInterest,
    }));
}

export interface LumpSumEffectOutcome {
    paymentAfterRefix: number;
    payoffMonth: number;
    payoffDate?: YearMonth;
    totalInterest: number;
    interestSaved: number;
}

/** The plan's lump sum taken both ways: a shorter term or a lower payment. */
export function compareLumpSumEffects(
    facts: MortgageFacts,
    settings: PlanSettings,
    today: Date,
): Record<PlanSettings["lumpSumEffect"], LumpSumEffectOutcome> {
    const run = (
        lumpSumEffect: PlanSettings["lumpSumEffect"],
    ): LumpSumEffectOutcome => {
        const result = simulatePlan(
            facts,
            { ...settings, lumpSumEffect },
            today,
        );
        return {
            paymentAfterRefix: result.paymentAfterRefix,
            payoffMonth: result.payoffMonth,
            payoffDate: result.payoffDate,
            totalInterest: result.totalInterest,
            interestSaved: result.interestSaved,
        };
    };
    return {
        reduceTerm: run("reduceTerm"),
        reducePayment: run("reducePayment"),
    };
}

export type LtvTargetWorth =
    | { status: "no-target" }
    /** No rate is entered for reaching the target, so it is worth nothing here. */
    | { status: "no-rate" }
    | {
          status: "worth";
          /** Whether the plan as it stands reaches the target. */
          planReaches: boolean;
          /** The lump sum the comparison pays in: the plan's, or enough to reach the target. */
          lumpSum: number;
          rateIfReached: number;
          rateOtherwise: number;
          paymentIfReached: number;
          paymentOtherwise: number;
          /** Positive when reaching the target lowers the payment. */
          paymentSaving: number;
          interestIfReached: number;
          interestOtherwise: number;
          /** Positive when reaching the target saves interest. */
          interestSaving: number;
      };

/**
 * What reaching the LTV target is worth, on the household's own figure for
 * the rate it would bring (`rateAtTarget`). The plan is run with a lump sum
 * that reaches the target (the plan's own, or the smallest that does) twice:
 * once at the target rate and once at the ordinary rate, so the difference is
 * the rate alone, not the extra money.
 *
 * With no target rate entered there is nothing to compare, and the answer
 * says so rather than inventing a benefit.
 */
export function ltvTargetWorth(
    facts: MortgageFacts,
    settings: PlanSettings,
    today: Date,
): LtvTargetWorth {
    if (settings.targetLtvPercent === null) return { status: "no-target" };
    if (settings.rateAtTarget === null) return { status: "no-rate" };

    const plan = simulatePlan(facts, settings, today);
    const target = plan.ltvTarget;
    if (!target) return { status: "no-target" };

    const planReaches = target.status !== "short";
    // Rounded up to the euro so rounding never leaves it a cent short.
    const lumpSum = planReaches
        ? plan.lumpSumApplied
        : Math.ceil(target.requiredLumpSum);
    const reaching = { ...settings, lumpSum };
    const ifReached = simulatePlan(facts, reaching, today);
    const otherwise = simulatePlan(
        facts,
        { ...reaching, rateAtTarget: null },
        today,
    );

    return {
        status: "worth",
        planReaches,
        lumpSum,
        rateIfReached: ifReached.rateAfterFix,
        rateOtherwise: otherwise.rateAfterFix,
        paymentIfReached: ifReached.paymentAfterRefix,
        paymentOtherwise: otherwise.paymentAfterRefix,
        paymentSaving:
            otherwise.paymentAfterRefix - ifReached.paymentAfterRefix,
        interestIfReached: ifReached.totalInterest,
        interestOtherwise: otherwise.totalInterest,
        interestSaving: otherwise.totalInterest - ifReached.totalInterest,
    };
}
