/**
 * What a little more money does to the plan, lever by lever: saving more
 * during the fix, overpaying more during it (where the allowance lets money
 * in), or overpaying more after it. Each lever is the plan with one change,
 * compared with the plan as it stands.
 */

import type { PlanSettings } from "@/lib/schemas/plan";
import { allowanceIsNil, type MortgageFacts } from "./facts";
import { type PlanResult, simulatePlan } from "./simulate";

export type LeverId =
    | "save-during-fix"
    | "overpay-during-fix"
    | "overpay-after-fix";

export interface LeverEffect {
    id: LeverId;
    label: string;
    /**
     * The extra money the lever asks for, in total: every month of the fix
     * left, or every month from the refix until the mortgage is paid off.
     */
    extraPaidIn: number;
    payoffMonth: number;
    /** Months earlier than the plan as it stands. */
    monthsSaved: number;
    /** Interest saved against the plan as it stands. */
    interestSaved: number;
    /** Interest saved per euro of extra money. */
    interestSavedPerEuro: number;
    /** True when the extra money is what carries the plan to the LTV target. */
    reachesTarget: boolean;
}

export interface PlanSensitivity {
    monthlyStep: number;
    base: PlanResult;
    levers: LeverEffect[];
}

const reached = (result: PlanResult) =>
    result.ltvTarget !== undefined && result.ltvTarget.status !== "short";

/**
 * Each lever, `monthlyStep` a month more. Saving more during the fix pays the
 * extra in with the lump sum, even when the lump sum is a set amount, so the
 * lever measures putting the money in rather than holding it. Overpaying
 * during the fix is offered only while the fix has months left and the
 * allowance lets money in; what the allowance turns away joins the lump sum
 * in the same way.
 */
export function planSensitivity(
    facts: MortgageFacts,
    settings: PlanSettings,
    today: Date,
    monthlyStep = 100,
): PlanSensitivity {
    const base = simulatePlan(facts, settings, today);
    const levers: LeverEffect[] = [];

    const effect = (
        id: LeverId,
        label: string,
        result: PlanResult,
        extraPaidIn: number,
    ): LeverEffect => {
        const interestSaved = base.totalInterest - result.totalInterest;
        return {
            id,
            label,
            extraPaidIn,
            payoffMonth: result.payoffMonth,
            monthsSaved: base.payoffMonth - result.payoffMonth,
            interestSaved,
            interestSavedPerEuro:
                extraPaidIn > 0 ? interestSaved / extraPaidIn : 0,
            reachesTarget: reached(result) && !reached(base),
        };
    };
    const withLump = (extra: number): Pick<PlanSettings, "lumpSum"> => ({
        lumpSum: settings.lumpSum === null ? null : settings.lumpSum + extra,
    });

    if (base.savingMonths > 0) {
        const extra = monthlyStep * base.savingMonths;
        levers.push(
            effect(
                "save-during-fix",
                "Save more during the fix",
                simulatePlan(
                    facts,
                    {
                        ...settings,
                        monthlySaving: settings.monthlySaving + monthlyStep,
                        ...withLump(extra),
                    },
                    today,
                ),
                extra,
            ),
        );

        if (!allowanceIsNil(facts.allowance)) {
            const more = {
                ...settings,
                monthlyOverpaymentDuringFix:
                    settings.monthlyOverpaymentDuringFix + monthlyStep,
            };
            const turnedAway = (result: PlanResult) =>
                result.overpaymentRequestedDuringFix -
                result.overpaymentAppliedDuringFix;
            let result = simulatePlan(facts, more, today);
            const extraTurnedAway = turnedAway(result) - turnedAway(base);
            if (settings.lumpSum !== null && extraTurnedAway > 0.5) {
                result = simulatePlan(
                    facts,
                    { ...more, ...withLump(extraTurnedAway) },
                    today,
                );
            }
            levers.push(
                effect(
                    "overpay-during-fix",
                    "Overpay more during the fix",
                    result,
                    extra,
                ),
            );
        }
    }

    if (base.refixMonth < facts.termMonths) {
        const result = simulatePlan(
            facts,
            {
                ...settings,
                monthlyOverpaymentAfterFix:
                    settings.monthlyOverpaymentAfterFix + monthlyStep,
            },
            today,
        );
        const monthsOverpaying = Math.max(
            0,
            result.payoffMonth - result.refixMonth,
        );
        levers.push(
            effect(
                "overpay-after-fix",
                "Overpay more after the fix",
                result,
                monthlyStep * monthsOverpaying,
            ),
        );
    }

    return { monthlyStep, base, levers };
}
