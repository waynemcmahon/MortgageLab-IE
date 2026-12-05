/**
 * Simulate the household's plan against doing nothing: save (or overpay,
 * where the allowance lets it in) during the fix, pay a lump sum when the fix
 * ends, and overpay every month after.
 *
 * Built on `amortise()`; nothing here re-derives the amortisation arithmetic.
 * The plan runs from today: months already repaid are history and take no
 * overpayment. Amounts in euros, rates as percentages.
 */

import {
    type AmortisationInput,
    type AmortisationResult,
    amortise,
    balanceAtMonth,
    ltvPercent,
} from "@/lib/mortgage/overpayment-strategy";
import type { HouseValue, PlanSettings } from "@/lib/schemas/plan";
import type { YearMonth } from "./dates";
import {
    dateForMonth,
    loanInput,
    type MortgageFacts,
    planStartMonth,
} from "./facts";

const CENT = 0.005;

/** The house value expected at a given mortgage month. */
export function houseValueAt(
    facts: MortgageFacts,
    houseValue: HouseValue,
    month: number,
): number {
    if (houseValue.mode === "value") return houseValue.value;
    return (
        facts.propertyPrice *
        (1 + houseValue.annualPercent / 100) ** (month / 12)
    );
}

export interface LtvTargetAssessment {
    targetLtvPercent: number;
    /**
     * `met-before-lump`: the scheduled repayments (and any overpayments during
     * the fix) get there unaided; `reached`: the lump sum gets there;
     * `short`: it does not.
     */
    status: "met-before-lump" | "reached" | "short";
    /** The balance at which the target is met, at the refix valuation. */
    targetBalance: number;
    /** Lump sum needed at the refix to meet the target. */
    requiredLumpSum: number;
    /** How far the plan's lump sum falls short of it. */
    shortfall: number;
    /** Months left in the fix to save toward the shortfall. */
    monthsToSave: number;
    /**
     * Extra monthly saving for the rest of the fix that would close the
     * shortfall; `undefined` when there is no time left to save.
     */
    extraMonthlySaving?: number;
}

/** Whether a plan reaches an LTV target at the refix, and what it would take. */
export function assessLtvTarget(
    plan: Pick<
        PlanResult,
        | "balanceAtRefixBefore"
        | "lumpSumApplied"
        | "houseValueAtRefix"
        | "savingMonths"
    >,
    targetLtvPercent: number | null,
): LtvTargetAssessment | undefined {
    if (targetLtvPercent === null) return undefined;

    const targetBalance = (plan.houseValueAtRefix * targetLtvPercent) / 100;
    const requiredLumpSum = Math.max(
        0,
        plan.balanceAtRefixBefore - targetBalance,
    );
    const shortfall = Math.max(0, requiredLumpSum - plan.lumpSumApplied);

    return {
        targetLtvPercent,
        status:
            requiredLumpSum <= CENT
                ? "met-before-lump"
                : shortfall <= CENT
                  ? "reached"
                  : "short",
        targetBalance,
        requiredLumpSum,
        shortfall,
        monthsToSave: plan.savingMonths,
        extraMonthlySaving:
            shortfall <= CENT
                ? 0
                : plan.savingMonths > 0
                  ? shortfall / plan.savingMonths
                  : undefined,
    };
}

export interface PlanSeriesPoint {
    /** Mortgage month at the end of the year (0 is drawdown). */
    month: number;
    year: number;
    baseline: number;
    plan: number;
}

export interface PlanResult {
    /** Mortgage month the plan starts from (months already repaid). */
    startMonth: number;
    /**
     * The last month before the lump sum lands: the end of the fix, or the
     * start month once the fix has ended.
     */
    refixMonth: number;
    refixDate?: YearMonth;
    /** Months of the fix still to run, in which to save or overpay. */
    savingMonths: number;
    saved: number;
    /** Overpayment asked for, and let in, during the rest of the fix. */
    overpaymentRequestedDuringFix: number;
    overpaymentAppliedDuringFix: number;
    /** Cash on hand at the refix: reserve, savings, and what the allowance turned away. */
    cashAtRefix: number;
    lumpSum: number;
    /** The part of the lump sum the mortgage could take. */
    lumpSumApplied: number;
    /** Cash left after the lump sum; negative when it asks for more than the plan provides. */
    cashAfterLump: number;
    balanceAtRefixBefore: number;
    balanceAtRefixAfter: number;
    houseValueAtRefix: number;
    ltvAtRefixBefore: number;
    ltvAtRefixAfter: number;
    ltvTarget?: LtvTargetAssessment;
    /** The rate applied after the fix, once the target rate is or is not won. */
    rateAfterFix: number;
    /** Scheduled payment from the refix on; 0 when the lump sum clears the loan. */
    paymentAfterRefix: number;
    baselinePaymentAfterRefix: number;
    payoffMonth: number;
    payoffDate?: YearMonth;
    baselinePayoffMonth: number;
    baselinePayoffDate?: YearMonth;
    monthsSaved: number;
    totalInterest: number;
    baselineTotalInterest: number;
    interestSaved: number;
    totalOverpaid: number;
    /** Balance at each year end, and at the end of the term. */
    series: PlanSeriesPoint[];
}

function yearlySeries(
    termMonths: number,
    baseline: AmortisationResult,
    plan: AmortisationResult,
): PlanSeriesPoint[] {
    const points: PlanSeriesPoint[] = [];
    for (let year = 0; year * 12 < termMonths + 12; year++) {
        const month = Math.min(year * 12, termMonths);
        points.push({
            month,
            year,
            baseline: balanceAtMonth(baseline, month),
            plan: balanceAtMonth(plan, month),
        });
    }
    return points;
}

/**
 * A lump sum taken as a lower payment: the loan is re-amortised on the reduced
 * balance over the term that remains, as a new fix on the same end date would
 * be. Monthly overpayments after it still shorten the term.
 */
function reducePaymentRun(
    beforeRefix: AmortisationResult,
    refixMonth: number,
    lumpSum: number,
    balanceAfter: number,
    termMonths: number,
    rate: number,
    monthlyAfter: number,
): AmortisationResult {
    const after = amortise({
        principal: balanceAfter,
        termMonths: termMonths - refixMonth,
        segments: [{ rate, months: 0 }],
        monthlyOverpayment: monthlyAfter,
    });
    const before = beforeRefix.months.filter((m) => m.month <= refixMonth);
    const months = [
        ...before,
        ...after.months.map((m) => ({ ...m, month: m.month + refixMonth })),
    ];
    const payoffMonth = refixMonth + after.payoffMonth;

    return {
        months,
        totalInterest: months.reduce((sum, m) => sum + m.interest, 0),
        totalOverpaid:
            months.reduce((sum, m) => sum + m.overpayment, 0) + lumpSum,
        payoffMonth,
        monthsSaved: termMonths - payoffMonth,
        totalOverAllowance: 0,
        initialPayment: beforeRefix.initialPayment,
        finalPayment: months.at(-1)?.payment ?? beforeRefix.initialPayment,
    };
}

/**
 * Simulate a plan from `today` and compare it with doing nothing at the same
 * rates.
 *
 * The rate after the fix is `settings.rateAtTarget` when the plan reaches the
 * LTV target at the refix (and that rate is set), otherwise
 * `settings.rateAfterFix`; the baseline gets the target rate only if it
 * reaches the target unaided. Switching costs are not modelled.
 */
export function simulatePlan(
    facts: MortgageFacts,
    settings: PlanSettings,
    today: Date,
): PlanResult {
    const { termMonths, fixedMonths } = facts;
    const startMonth = planStartMonth(facts, today);
    const refixMonth = Math.max(fixedMonths, startMonth);
    const savingMonths = Math.max(0, fixedMonths - startMonth);
    const houseValueAtRefix = houseValueAt(
        facts,
        settings.houseValue,
        refixMonth,
    );
    const target = settings.targetLtvPercent;

    const duringFix =
        savingMonths > 0 ? settings.monthlyOverpaymentDuringFix : 0;
    const schedule = [
        { fromMonth: 1, monthlyAmount: 0 },
        ...(duringFix > 0
            ? [{ fromMonth: startMonth + 1, monthlyAmount: duringFix }]
            : []),
        {
            fromMonth: refixMonth + 1,
            monthlyAmount: settings.monthlyOverpaymentAfterFix,
        },
    ];
    const withPlan = (rate: number): AmortisationInput => ({
        ...loanInput(facts, rate),
        allowance: facts.allowance,
        allowanceEndMonth: fixedMonths > 0 ? fixedMonths : undefined,
        overpaymentSchedule: schedule,
    });

    // Months up to the refix do not depend on the rate after it, unless the
    // fix has already ended - then the assumed rate is the rate now.
    const fixRun = amortise(withPlan(settings.rateAfterFix));
    const balanceAtRefixBefore = balanceAtMonth(fixRun, refixMonth);
    const overpaymentAppliedDuringFix = fixRun.months
        .filter((m) => m.month > startMonth && m.month <= refixMonth)
        .reduce((sum, m) => sum + m.overpayment, 0);
    const overpaymentRequestedDuringFix = duringFix * savingMonths;

    const saved = settings.monthlySaving * savingMonths;
    const cashAtRefix =
        settings.reserve +
        saved +
        Math.max(
            0,
            overpaymentRequestedDuringFix - overpaymentAppliedDuringFix,
        );
    const lumpSum =
        refixMonth < termMonths ? (settings.lumpSum ?? cashAtRefix) : 0;
    const balanceAtRefixAfter = Math.max(0, balanceAtRefixBefore - lumpSum);
    const lumpSumApplied = balanceAtRefixBefore - balanceAtRefixAfter;

    const reaches = (balance: number) =>
        target !== null &&
        ltvPercent(balance, houseValueAtRefix) <= target + 1e-9;
    const rateFor = (balance: number) =>
        reaches(balance) && settings.rateAtTarget !== null
            ? settings.rateAtTarget
            : settings.rateAfterFix;

    const baselineUnaided = amortise(loanInput(facts, settings.rateAfterFix));
    const baseline = amortise(
        loanInput(facts, rateFor(balanceAtMonth(baselineUnaided, refixMonth))),
    );

    const rateAfterFix = rateFor(balanceAtRefixAfter);
    const lumpSums = lumpSumApplied > 0 ? { [refixMonth + 1]: lumpSum } : {};
    const plan =
        settings.lumpSumEffect === "reducePayment" &&
        lumpSumApplied > 0 &&
        balanceAtRefixAfter > CENT
            ? reducePaymentRun(
                  amortise(withPlan(rateAfterFix)),
                  refixMonth,
                  lumpSumApplied,
                  balanceAtRefixAfter,
                  termMonths,
                  rateAfterFix,
                  settings.monthlyOverpaymentAfterFix,
              )
            : amortise({ ...withPlan(rateAfterFix), lumpSums });

    const paymentInMonth = (result: AmortisationResult, month: number) =>
        result.payoffMonth >= month
            ? (result.months.find((m) => m.month === month)?.payment ?? 0)
            : 0;
    const paymentAfterRefix =
        balanceAtRefixAfter <= CENT ? 0 : paymentInMonth(plan, refixMonth + 1);

    const partial = {
        balanceAtRefixBefore,
        lumpSumApplied,
        houseValueAtRefix,
        savingMonths,
    };

    return {
        startMonth,
        refixMonth,
        refixDate: dateForMonth(facts, refixMonth),
        savingMonths,
        saved,
        overpaymentRequestedDuringFix,
        overpaymentAppliedDuringFix,
        cashAtRefix,
        lumpSum,
        lumpSumApplied,
        cashAfterLump: cashAtRefix - lumpSumApplied,
        balanceAtRefixBefore,
        balanceAtRefixAfter,
        houseValueAtRefix,
        ltvAtRefixBefore: ltvPercent(balanceAtRefixBefore, houseValueAtRefix),
        ltvAtRefixAfter: ltvPercent(balanceAtRefixAfter, houseValueAtRefix),
        ltvTarget: assessLtvTarget(partial, target),
        rateAfterFix,
        paymentAfterRefix,
        baselinePaymentAfterRefix: paymentInMonth(baseline, refixMonth + 1),
        payoffMonth: plan.payoffMonth,
        payoffDate: dateForMonth(facts, plan.payoffMonth),
        baselinePayoffMonth: baseline.payoffMonth,
        baselinePayoffDate: dateForMonth(facts, baseline.payoffMonth),
        monthsSaved: baseline.payoffMonth - plan.payoffMonth,
        totalInterest: plan.totalInterest,
        baselineTotalInterest: baseline.totalInterest,
        interestSaved: baseline.totalInterest - plan.totalInterest,
        totalOverpaid: plan.totalOverpaid,
        series: yearlySeries(termMonths, baseline, plan),
    };
}
