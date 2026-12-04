/**
 * Where spare money is best put: into the mortgage after the fix, a pension,
 * or an investment fund; what holding the lump-sum cash during the fix costs;
 * and what one-off income does as part of the lump sum.
 *
 * Arithmetic, not advice. The comparisons inherit the caveats of the engine
 * functions they wrap (`payoff-options.ts`, `reserve.ts`).
 */

import {
    compareOverpaymentVsInvesting,
    compareOverpaymentVsPension,
    futureValueOfMonthlyContribution,
    type InvestingComparison,
    type PensionComparison,
} from "@/lib/mortgage/payoff-options";
import {
    breakevenDepositRate,
    calculateHoldingCost,
    type HoldingCost,
    netOneOffIncome,
} from "@/lib/mortgage/reserve";
import type { PlanSettings } from "@/lib/schemas/plan";
import type { PayoffOptions } from "@/lib/schemas/scenario";
import { allowanceIsNil, type MortgageFacts } from "./facts";
import { simulatePlan } from "./simulate";

export interface SpareMoneyComparison {
    monthlyAmount: number;
    years: number;
    /** The rate overpaying earns: the plan's rate after the fix. */
    mortgageRate: number;
    /** The plan with the amount overpaid every month after the fix as well. */
    mortgage: {
        /**
         * The money compounded at the mortgage rate over `years`: what the
         * pension and the fund are measured against.
         */
        value: number;
        interestSaved: number;
        monthsSaved: number;
        payoffMonth: number;
    };
    pension?: PensionComparison;
    investing?: InvestingComparison;
}

/**
 * A spare monthly amount three ways. The pension and the fund are compared
 * with the same money compounded at the mortgage rate after the fix, over
 * `years`; each is left out when the scenario does not describe it.
 */
export function compareSpareMoney(params: {
    facts: MortgageFacts;
    settings: PlanSettings;
    today: Date;
    payoff: Pick<PayoffOptions, "pension" | "investing">;
    monthlyAmount: number;
    years: number;
}): SpareMoneyComparison {
    const { facts, settings, today, payoff, monthlyAmount, years } = params;
    const plan = simulatePlan(facts, settings, today);
    const more = simulatePlan(
        facts,
        {
            ...settings,
            monthlyOverpaymentAfterFix:
                settings.monthlyOverpaymentAfterFix + monthlyAmount,
        },
        today,
    );
    const mortgageRate = plan.rateAfterFix;
    const { pension, investing } = payoff;

    return {
        monthlyAmount,
        years,
        mortgageRate,
        mortgage: {
            value: futureValueOfMonthlyContribution(
                monthlyAmount,
                mortgageRate,
                years,
            ),
            interestSaved: plan.totalInterest - more.totalInterest,
            monthsSaved: plan.payoffMonth - more.payoffMonth,
            payoffMonth: more.payoffMonth,
        },
        pension: pension
            ? compareOverpaymentVsPension({
                  monthlyAmount,
                  mortgageRate,
                  marginalReliefPercent: pension.marginalReliefPercent,
                  expectedPensionReturnPercent: pension.expectedReturnPercent,
                  years,
                  drawdownTaxPercent: pension.drawdownTaxPercent,
              })
            : undefined,
        investing: investing
            ? compareOverpaymentVsInvesting({
                  monthlyAmount,
                  mortgageRate,
                  years,
                  returnsPercent: investing.returnsPercent,
                  tax: {
                      type: "exitTax",
                      ratePercent: investing.exitTaxPercent,
                      deemedDisposalYears: investing.deemedDisposalYears,
                  },
              })
            : undefined,
    };
}

export interface ReserveHoldingCost {
    amount: number;
    /** Months of the fix left, over which the cash is held. */
    months: number;
    /** The rate the cash would cancel if it were in the mortgage: the fixed rate. */
    mortgageRate: number;
    /** False when the allowance takes nothing during the fix. */
    canGoInDuringFix: boolean;
    cost: HoldingCost;
    /** The deposit rate at which holding costs nothing, after tax. */
    breakevenRate: number;
}

/**
 * What holding the reserve in cash for the rest of the fix costs at a deposit
 * rate, against having it in the mortgage at the fixed rate. `undefined` with
 * no reserve or no fix left.
 */
export function reserveHoldingCost(params: {
    facts: MortgageFacts;
    settings: PlanSettings;
    today: Date;
    depositRatePercent: number;
    dirtPercent: number;
}): ReserveHoldingCost | undefined {
    const { facts, settings, today, depositRatePercent, dirtPercent } = params;
    const { savingMonths } = simulatePlan(facts, settings, today);
    if (settings.reserve <= 0 || savingMonths <= 0) return undefined;

    const [cost] = calculateHoldingCost({
        amount: settings.reserve,
        months: savingMonths,
        mortgageRatePercent: facts.rate,
        depositRatesPercent: [depositRatePercent],
        dirtPercent,
    });
    return {
        amount: settings.reserve,
        months: savingMonths,
        mortgageRate: facts.rate,
        canGoInDuringFix: !allowanceIsNil(facts.allowance),
        cost,
        breakevenRate: breakevenDepositRate(facts.rate, dirtPercent),
    };
}

export interface OneOffIncomeEffect {
    gross: number;
    net: number;
    /** Interest saved against the plan without it, when it joins the lump sum. */
    interestSaved?: number;
    monthsSaved?: number;
}

/**
 * One-off income after tax, added to the lump sum at the refix. Income that
 * arrives after the refix cannot join it, so only the amount after tax is
 * given for it.
 */
export function oneOffIncomeEffects(params: {
    facts: MortgageFacts;
    settings: PlanSettings;
    today: Date;
    income: NonNullable<PayoffOptions["oneOffIncome"]>;
}): { joinsLumpSum: boolean; effects: OneOffIncomeEffect[] } {
    const { facts, settings, today, income } = params;
    const plan = simulatePlan(facts, settings, today);
    const joinsLumpSum =
        plan.refixMonth < facts.termMonths && income.atMonth <= plan.refixMonth;

    return {
        joinsLumpSum,
        effects: income.grossAmounts.map((gross) => {
            const net = netOneOffIncome(gross, income.marginalTaxPercent);
            if (!joinsLumpSum) return { gross, net };

            const result = simulatePlan(
                facts,
                {
                    ...settings,
                    reserve: settings.reserve + net,
                    lumpSum:
                        settings.lumpSum === null
                            ? null
                            : settings.lumpSum + net,
                },
                today,
            );
            return {
                gross,
                net,
                interestSaved: plan.totalInterest - result.totalInterest,
                monthsSaved: plan.payoffMonth - result.payoffMonth,
            };
        }),
    };
}
