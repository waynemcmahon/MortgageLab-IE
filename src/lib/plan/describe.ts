/**
 * Plain-English descriptions of a plan and its outcome, for the pages to show
 * as they are. Kept here so the wording is tested with the numbers.
 */

import { euro, percent } from "@/lib/scenario/format";
import type { PlanSettings } from "@/lib/schemas/plan";
import { formatDuration } from "./dates";
import { dateForMonth, describeMonth, type MortgageFacts } from "./facts";
import type { PlanResult } from "./simulate";

/** The plan as a short list of steps, leaving out what it does not use. */
export function describePlanSteps(
    facts: MortgageFacts,
    settings: PlanSettings,
    result: PlanResult,
): string[] {
    const steps: string[] = [];
    const fixLeft = formatDuration(result.savingMonths);

    if (result.saved > 0) {
        steps.push(
            `Save ${euro(settings.monthlySaving)} a month for the ${fixLeft} left on the fix (${euro(result.saved)}).`,
        );
    }

    if (result.overpaymentRequestedDuringFix > 0) {
        const applied = result.overpaymentAppliedDuringFix;
        steps.push(
            applied >= result.overpaymentRequestedDuringFix - 0.5
                ? `Overpay ${euro(settings.monthlyOverpaymentDuringFix)} a month during the fix.`
                : `Overpay ${euro(settings.monthlyOverpaymentDuringFix)} a month during the fix; the fee-free allowance lets in ${euro(applied)} of the ${euro(result.overpaymentRequestedDuringFix)}, and the rest is kept for the lump sum.`,
        );
    }

    if (result.lumpSumApplied > 0) {
        const when =
            facts.fixedMonths > 0 && result.savingMonths > 0
                ? `when the fix ends in ${describeMonth(facts, result.refixMonth)}`
                : "now";
        const kept =
            result.cashAfterLump > 0.5
                ? `, keeping ${euro(result.cashAfterLump)}`
                : "";
        steps.push(`Pay ${euro(result.lumpSumApplied)} in ${when}${kept}.`);
    }

    if (settings.monthlyOverpaymentAfterFix > 0) {
        steps.push(
            `Then overpay ${euro(settings.monthlyOverpaymentAfterFix)} a month, at ${percent(result.rateAfterFix)}.`,
        );
    }

    if (steps.length === 0) {
        steps.push("Pay the scheduled repayments and nothing more.");
    }

    return steps;
}

/** Whether the plan reaches the LTV target at the refix, in a sentence. */
export function describeLtvTarget(
    result: PlanResult,
): { reached: boolean; text: string } | undefined {
    const target = result.ltvTarget;
    if (!target) return undefined;

    const goal = `${target.targetLtvPercent}%`;
    switch (target.status) {
        case "met-before-lump":
            return {
                reached: true,
                text: `Below ${goal} at the refix without a lump sum (${percent(result.ltvAtRefixBefore, 1)}).`,
            };
        case "reached":
            return {
                reached: true,
                text: `Reaches ${goal}: ${percent(result.ltvAtRefixAfter, 1)} after the lump sum.`,
            };
        case "short":
            return {
                reached: false,
                text:
                    `Short of ${goal} by ${euro(target.shortfall)} (${percent(result.ltvAtRefixAfter, 1)} after the lump sum)` +
                    (target.extraMonthlySaving !== undefined
                        ? `; saving ${euro(target.extraMonthlySaving)} a month more would close it.`
                        : "."),
            };
    }
}

export interface BalanceChartPoint {
    /** Calendar year with a drawdown date, otherwise "Year N". */
    label: string;
    month: number;
    baseline: number;
    plan: number;
}

/** The plan's yearly series, labelled for a chart axis. */
export function balanceChartPoints(
    facts: MortgageFacts,
    result: PlanResult,
): { points: BalanceChartPoint[]; refixLabel?: string } {
    const points = result.series.map((point) => {
        const date = dateForMonth(facts, point.month);
        return {
            label: date ? String(date.year) : `Year ${point.year}`,
            month: point.month,
            baseline: point.baseline,
            plan: point.plan,
        };
    });
    const refixLabel =
        facts.fixedMonths > 0 || result.lumpSumApplied > 0
            ? points.find((point) => point.month >= result.refixMonth)?.label
            : undefined;

    return { points, refixLabel };
}
