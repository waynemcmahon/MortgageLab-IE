/**
 * Comparing ways to pay a mortgage down faster: a ladder of monthly
 * overpayments, lump-sum timing, term-versus-payment, deposit size, and
 * overpaying against a pension contribution.
 *
 * Every function here wraps `amortise()` and reports the difference against
 * paying the schedule as written, so the numbers are directly comparable.
 *
 * Amounts are unit-agnostic: pass euros and you get euros back. Rates are
 * percentages (3.2 means 3.2%).
 */

import {
    type AmortisationInput,
    type AmortisationResult,
    amortise,
    balanceAtMonth,
    type OverpaymentEffect,
} from "./overpayment-strategy";

/** The loan as written, with no overpayments: the yardstick for everything else. */
type BaseLoan = Omit<
    AmortisationInput,
    "monthlyOverpayment" | "overpaymentStartMonth" | "lumpSums" | "effect"
>;

export interface OverpaymentOutcome {
    /** The recurring monthly overpayment requested. */
    requested: number;
    /** What actually went in, after any fee-free allowance cap. */
    applied: number;
    /** True when the allowance held the overpayment below what was requested. */
    cappedByAllowance: boolean;
    monthlyPayment: number;
    payoffMonth: number;
    monthsSaved: number;
    totalInterest: number;
    interestSaved: number;
    totalOverpaid: number;
}

function summarise(
    requested: number,
    result: AmortisationResult,
    baseline: AmortisationResult,
): OverpaymentOutcome {
    // Compare the first full year: enough to see an allowance bite without
    // being thrown off by the loan clearing early.
    const appliedInYearOne = result.months
        .slice(0, 12)
        .reduce((sum, month) => sum + month.overpayment, 0);
    const applied = appliedInYearOne / 12;

    return {
        requested,
        applied,
        cappedByAllowance: requested > 0 && applied < requested - 0.01,
        monthlyPayment: result.initialPayment,
        payoffMonth: result.payoffMonth,
        monthsSaved: result.monthsSaved,
        totalInterest: result.totalInterest,
        interestSaved: baseline.totalInterest - result.totalInterest,
        totalOverpaid: result.totalOverpaid,
    };
}

/**
 * Interest saved and term cut for each monthly overpayment in `amounts`.
 *
 * The saving per euro overpaid falls as the amount rises, because each extra
 * euro is cancelling interest over a shorter remaining term.
 */
export function compareOverpaymentLadder(
    loan: BaseLoan,
    amounts: number[],
    effect: OverpaymentEffect = "reduceTerm",
): OverpaymentOutcome[] {
    const baseline = amortise(loan);

    return amounts.map((monthlyOverpayment) =>
        summarise(
            monthlyOverpayment,
            amortise({ ...loan, monthlyOverpayment, effect }),
            baseline,
        ),
    );
}

export interface LumpSumOutcome {
    /** Year of the mortgage the lump sum lands in. */
    atYear: number;
    amount: number;
    /** What actually went in, after any fee-free allowance cap. */
    applied: number;
    payoffMonth: number;
    monthsSaved: number;
    interestSaved: number;
    /** Interest saved compared with paying the same lump sum in year one. */
    costOfDelay: number;
}

/**
 * The same lump sum paid in different years.
 *
 * Delay costs money: a lump sum paid later has fewer years left to cancel
 * interest over. `costOfDelay` prices the wait against paying in year one.
 */
export function compareLumpSumTiming(
    loan: BaseLoan,
    amount: number,
    atYears: number[],
): LumpSumOutcome[] {
    const baseline = amortise(loan);

    const run = (atYear: number) => {
        // Month 1 of the given year: year 1 is month 1, year 2 is month 13.
        const month = (atYear - 1) * 12 + 1;
        const result = amortise({ ...loan, lumpSums: { [month]: amount } });
        const applied =
            result.months.find((m) => m.month === month)?.overpayment ?? 0;

        return { result, applied };
    };

    const earliest = Math.min(...atYears);
    const reference = run(earliest);
    const referenceSaving =
        baseline.totalInterest - reference.result.totalInterest;

    return atYears.map((atYear) => {
        const { result, applied } = run(atYear);
        const interestSaved = baseline.totalInterest - result.totalInterest;

        return {
            atYear,
            amount,
            applied,
            payoffMonth: result.payoffMonth,
            monthsSaved: result.monthsSaved,
            interestSaved,
            costOfDelay: referenceSaving - interestSaved,
        };
    });
}

export interface EffectComparison {
    monthlyOverpayment: number;
    reduceTerm: {
        totalInterest: number;
        payoffMonth: number;
        finalPayment: number;
    };
    reducePayment: {
        totalInterest: number;
        payoffMonth: number;
        finalPayment: number;
        /** How far the scheduled payment falls by the end. */
        paymentReduction: number;
    };
    /** Extra interest paid by keeping the term instead of shortening it. */
    extraInterestFromReducingPayment: number;
}

/**
 * The same overpayment, directed at the term versus at the payment.
 *
 * Shortening the term always costs less interest, because the balance falls
 * faster. Lowering the payment buys monthly headroom instead — which is worth
 * something if income is uncertain, but it is not free.
 */
export function compareOverpaymentEffects(
    loan: BaseLoan,
    monthlyOverpayment: number,
): EffectComparison {
    const term = amortise({
        ...loan,
        monthlyOverpayment,
        effect: "reduceTerm",
    });
    const payment = amortise({
        ...loan,
        monthlyOverpayment,
        effect: "reducePayment",
    });

    return {
        monthlyOverpayment,
        reduceTerm: {
            totalInterest: term.totalInterest,
            payoffMonth: term.payoffMonth,
            finalPayment: term.finalPayment,
        },
        reducePayment: {
            totalInterest: payment.totalInterest,
            payoffMonth: payment.payoffMonth,
            finalPayment: payment.finalPayment,
            paymentReduction: payment.initialPayment - payment.finalPayment,
        },
        extraInterestFromReducingPayment:
            payment.totalInterest - term.totalInterest,
    };
}

export interface DepositStrategy {
    id: string;
    label: string;
    /** LTV to borrow at, which sets the loan and so the deposit. */
    ltvPercent: number;
    /** An optional lump sum, e.g. redeploying a retained buffer later. */
    lumpSum?: { amount: number; atYear: number };
}

export interface DepositStrategyOutcome {
    id: string;
    label: string;
    loan: number;
    deposit: number;
    ltvPercent: number;
    /** Cash left at closing, before any later lump sum. */
    bufferAfterClosing: number;
    /**
     * Cash left the month the lump sum lands, counting what was saved in the
     * meantime. Undefined when the strategy has no lump sum.
     */
    bufferAtLumpSum?: number;
    /** True when the buffer holds at closing and when any lump sum lands. */
    keepsMinimumBuffer: boolean;
    monthlyPayment: number;
    totalInterest: number;
    payoffMonth: number;
    /** Interest against the cheapest strategy in the set. */
    interestVsBest: number;
}

/**
 * Compare borrowing less up front against borrowing more and keeping cash.
 *
 * A bigger deposit always costs less interest at the same payment. But
 * borrowing more sets a higher scheduled payment, so paying the retained cash
 * in later as a lump sum drops the balance to where the bigger deposit would
 * have put it while that higher payment persists - which can beat the bigger
 * deposit outright.
 *
 * `monthlySaving` matters: a strategy that pays a lump sum in year two has had
 * two years to rebuild cash first, so judging its buffer by the closing figure
 * alone understates it badly.
 */
export function compareDepositStrategies(params: {
    purchasePrice: number;
    borrowingCap: number;
    termMonths: number;
    segments: BaseLoan["segments"];
    allowance?: BaseLoan["allowance"];
    allowanceEndMonth?: number;
    cashAvailable: number;
    closingCosts: number;
    minimumBuffer: number;
    monthlyOverpayment?: number;
    /** Cash saved each month, used to judge the buffer when a lump sum lands. */
    monthlySaving?: number;
    strategies: DepositStrategy[];
}): DepositStrategyOutcome[] {
    const {
        purchasePrice,
        borrowingCap,
        termMonths,
        segments,
        allowance,
        allowanceEndMonth,
        cashAvailable,
        closingCosts,
        minimumBuffer,
        monthlyOverpayment = 0,
        monthlySaving = 0,
        strategies,
    } = params;

    const outcomes = strategies.map((strategy) => {
        const loan = Math.min(
            (purchasePrice * strategy.ltvPercent) / 100,
            borrowingCap,
        );
        const deposit = purchasePrice - loan;
        const lumpSumMonth = strategy.lumpSum
            ? (strategy.lumpSum.atYear - 1) * 12 + 1
            : undefined;

        const result = amortise({
            principal: loan,
            termMonths,
            segments,
            allowance,
            allowanceEndMonth,
            monthlyOverpayment,
            lumpSums:
                lumpSumMonth !== undefined && strategy.lumpSum
                    ? { [lumpSumMonth]: strategy.lumpSum.amount }
                    : undefined,
        });

        const bufferAfterClosing = cashAvailable - deposit - closingCosts;

        const bufferAtLumpSum =
            strategy.lumpSum && lumpSumMonth !== undefined
                ? bufferAfterClosing +
                  monthlySaving * (lumpSumMonth - 1) -
                  strategy.lumpSum.amount
                : undefined;

        return {
            id: strategy.id,
            label: strategy.label,
            loan,
            deposit,
            ltvPercent: (loan / purchasePrice) * 100,
            bufferAfterClosing,
            bufferAtLumpSum,
            keepsMinimumBuffer:
                bufferAfterClosing >= minimumBuffer &&
                (bufferAtLumpSum === undefined ||
                    bufferAtLumpSum >= minimumBuffer),
            monthlyPayment: result.initialPayment,
            totalInterest: result.totalInterest,
            payoffMonth: result.payoffMonth,
            interestVsBest: 0,
        };
    });

    const best = Math.min(...outcomes.map((o) => o.totalInterest));

    return outcomes.map((outcome) => ({
        ...outcome,
        interestVsBest: outcome.totalInterest - best,
    }));
}

/** Future value of a monthly contribution compounded at an annual rate. */ export function futureValueOfMonthlyContribution(
    monthlyAmount: number,
    annualRatePercent: number,
    years: number,
): number {
    const months = years * 12;
    if (annualRatePercent === 0) return monthlyAmount * months;

    const monthlyRate = annualRatePercent / 100 / 12;
    return (monthlyAmount * ((1 + monthlyRate) ** months - 1)) / monthlyRate;
}

export interface PensionComparison {
    monthlyAmount: number;
    years: number;
    /** Future value of overpaying, compounded at the mortgage rate. */
    mortgageValue: number;
    /** Gross contribution the same net cost buys, after income tax relief. */
    grossPensionContribution: number;
    /** Pension pot before drawdown tax. */
    pensionValueGross: number;
    /** Pension pot after the tax-free share and drawdown tax. */
    pensionValueNet: number;
    /** Pension return at which the two come out level. */
    breakevenReturnPercent?: number;
    pensionWins: boolean;
    advantage: number;
}

const BISECTION_ITERATIONS = 80;
/** Share of an Irish pension pot drawable tax-free, subject to limits. */
const TAX_FREE_LUMP_SUM_SHARE = 0.25;

/**
 * Overpaying the mortgage against putting the same net amount into a pension.
 *
 * Overpaying earns a guaranteed return equal to the mortgage rate. A pension
 * starts ahead because income tax relief grosses the contribution up — €1 of
 * net pay buys €1/(1 - relief) in the pot — but the return is not guaranteed
 * and drawdown is taxed.
 *
 * This is arithmetic, not advice. It ignores age-related contribution limits,
 * employer matching, the Standard Fund Threshold, and the fact that the
 * mortgage return is certain while the pension's is not.
 */
export function compareOverpaymentVsPension(params: {
    /** Net euros per month available either way. */
    monthlyAmount: number;
    mortgageRate: number;
    /** Income tax relief on pension contributions, as a percentage. */
    marginalReliefPercent: number;
    expectedPensionReturnPercent: number;
    years: number;
    /** Tax on the portion of the pot that is not drawn tax-free. */
    drawdownTaxPercent?: number;
}): PensionComparison {
    const {
        monthlyAmount,
        mortgageRate,
        marginalReliefPercent,
        expectedPensionReturnPercent,
        years,
        drawdownTaxPercent = marginalReliefPercent,
    } = params;

    const reliefFactor = 1 / (1 - marginalReliefPercent / 100);
    const grossMonthly = monthlyAmount * reliefFactor;

    // Net-of-drawdown-tax multiplier on the pot.
    const netOfTax =
        TAX_FREE_LUMP_SUM_SHARE +
        (1 - TAX_FREE_LUMP_SUM_SHARE) * (1 - drawdownTaxPercent / 100);

    const mortgageValue = futureValueOfMonthlyContribution(
        monthlyAmount,
        mortgageRate,
        years,
    );
    const pensionValueGross = futureValueOfMonthlyContribution(
        grossMonthly,
        expectedPensionReturnPercent,
        years,
    );
    const pensionValueNet = pensionValueGross * netOfTax;

    // The pension return that matches overpaying, found by bisection.
    const netPensionAt = (rate: number) =>
        futureValueOfMonthlyContribution(grossMonthly, rate, years) * netOfTax;

    let breakevenReturnPercent: number | undefined;
    if (netPensionAt(0) < mortgageValue) {
        let low = 0;
        let high = Math.max(mortgageRate * 2, 20);

        if (netPensionAt(high) >= mortgageValue) {
            for (let i = 0; i < BISECTION_ITERATIONS; i++) {
                const mid = (low + high) / 2;
                if (netPensionAt(mid) < mortgageValue) low = mid;
                else high = mid;
            }
            breakevenReturnPercent = high;
        }
    } else {
        // Tax relief alone already beats the mortgage, at any return.
        breakevenReturnPercent = 0;
    }

    return {
        monthlyAmount,
        years,
        mortgageValue,
        grossPensionContribution: grossMonthly,
        pensionValueGross,
        pensionValueNet,
        breakevenReturnPercent,
        pensionWins: pensionValueNet > mortgageValue,
        advantage: pensionValueNet - mortgageValue,
    };
}

/** Balance at the end of a given year, from an amortisation schedule. */
export function balanceAtYear(
    result: AmortisationResult,
    year: number,
): number {
    return balanceAtMonth(result, year * 12);
}
