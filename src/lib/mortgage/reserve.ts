/**
 * What to do with a cash reserve held alongside a fixed-rate mortgage: pay it
 * in as a lump sum when the fix ends, feed it in during the fix as fast as the
 * allowance permits, or spend some of it on something else.
 *
 * The answer turns on the overpayment allowance. A balance-based allowance
 * lets most reserves go in at once; a payment-based one lets in a trickle, and
 * the rest has to wait for the end of the fix whatever is preferred.
 *
 * Amounts are unit-agnostic. Rates are percentages (3.2 means 3.2%).
 */

import {
    type AmortisationInput,
    type AmortisationResult,
    amortise,
    balanceAtMonth,
    type OverpaymentAllowance,
} from "./overpayment-strategy";

type Loan = Pick<AmortisationInput, "principal" | "termMonths" | "segments">;

export interface ReserveUse {
    id: "hold-then-lump" | "as-fast-as-permitted" | "spend-then-lump";
    label: string;
    /** Paid into the mortgage while the fix is running. */
    paidDuringFix: number;
    /** Paid in the first month after the fix ends. */
    paidAtEndOfFix: number;
    spentElsewhere: number;
    /** Average cash still on hand across the fixed period. */
    averageCashHeldDuringFix: number;
    balanceAtEndOfFix: number;
    totalInterest: number;
    interestSaved: number;
    payoffMonth: number;
    monthsSaved: number;
}

function describe(
    id: ReserveUse["id"],
    label: string,
    result: AmortisationResult,
    baseline: AmortisationResult,
    fixedMonths: number,
    reserve: number,
    spentElsewhere: number,
): ReserveUse {
    const paidDuringFix = result.months
        .filter((month) => month.month <= fixedMonths)
        .reduce((sum, month) => sum + month.overpayment, 0);
    const paidAtEndOfFix =
        result.months.find((month) => month.month === fixedMonths + 1)
            ?.overpayment ?? 0;

    // Cash on hand at the start of each fixed month, averaged.
    let cash = reserve - spentElsewhere;
    let cashMonths = 0;
    for (let month = 1; month <= fixedMonths; month++) {
        cashMonths += cash;
        cash -=
            result.months.find((entry) => entry.month === month)?.overpayment ??
            0;
    }

    return {
        id,
        label,
        paidDuringFix,
        paidAtEndOfFix,
        spentElsewhere,
        averageCashHeldDuringFix:
            fixedMonths > 0 ? cashMonths / fixedMonths : 0,
        balanceAtEndOfFix: balanceAtMonth(result, fixedMonths),
        totalInterest: result.totalInterest,
        interestSaved: baseline.totalInterest - result.totalInterest,
        payoffMonth: result.payoffMonth,
        monthsSaved: result.monthsSaved,
    };
}

/**
 * Compare uses of a reserve against one another and against never paying it
 * into the mortgage at all.
 *
 * @param allowance - The fee-free allowance during the fix. Only the
 *   "as fast as permitted" strategy depends on it.
 * @param spendElsewhere - Portion of the reserve spent on something else, with
 *   the remainder paid in when the fix ends.
 */
export function compareReserveUses(params: {
    loan: Loan;
    reserve: number;
    fixedMonths: number;
    allowance?: OverpaymentAllowance;
    spendElsewhere?: number;
}): ReserveUse[] {
    const {
        loan,
        reserve,
        fixedMonths,
        allowance,
        spendElsewhere = 0,
    } = params;
    const baseline = amortise(loan);
    const endOfFix = fixedMonths + 1;

    const holdThenLump = amortise({
        ...loan,
        lumpSums: { [endOfFix]: reserve },
    });

    // Offer the whole pot every month; the allowance decides how much lands,
    // and whatever is left goes in the month the fix ends.
    const asFastAsPermitted = amortise({
        ...loan,
        monthlyOverpayment: reserve,
        maxTotalOverpayment: reserve,
        allowance,
        allowanceEndMonth: fixedMonths,
    });

    const uses = [
        describe(
            "hold-then-lump",
            "Hold it, lump sum when the fix ends",
            holdThenLump,
            baseline,
            fixedMonths,
            reserve,
            0,
        ),
        describe(
            "as-fast-as-permitted",
            "Pay in as fast as the allowance permits",
            asFastAsPermitted,
            baseline,
            fixedMonths,
            reserve,
            0,
        ),
    ];

    if (spendElsewhere > 0) {
        const remainder = Math.max(0, reserve - spendElsewhere);
        const spendThenLump = amortise({
            ...loan,
            lumpSums: remainder > 0 ? { [endOfFix]: remainder } : {},
        });

        uses.push(
            describe(
                "spend-then-lump",
                "Spend some, lump sum the rest when the fix ends",
                spendThenLump,
                baseline,
                fixedMonths,
                reserve,
                Math.min(spendElsewhere, reserve),
            ),
        );
    }

    return uses;
}

export interface LumpSumAtReview {
    amount: number;
    /** Balance straight after the lump sum lands. */
    balanceAfter: number;
    reduceTerm: {
        payoffMonth: number;
        monthsSaved: number;
        interestSaved: number;
        monthlyPayment: number;
    };
    reducePayment: {
        monthlyPayment: number;
        /** Fall in the scheduled payment against paying no lump sum. */
        paymentReduction: number;
        interestSaved: number;
    };
}

/**
 * A lump sum paid in a given month, taken either as a shorter term or as a
 * lower payment.
 *
 * At the end of a fix both options are open at once, which is the moment to
 * choose: the same money either ends the mortgage sooner or cuts the monthly
 * outgoing from then on.
 */
export function compareLumpSumsAtMonth(
    loan: Loan,
    amounts: number[],
    atMonth: number,
): LumpSumAtReview[] {
    const baseline = amortise(loan);
    const paymentAfter = (result: AmortisationResult) =>
        result.months.find((month) => month.month === atMonth + 1)?.payment ??
        0;

    return amounts.map((amount) => {
        const term = amortise({ ...loan, lumpSums: { [atMonth]: amount } });
        const payment = amortise({
            ...loan,
            lumpSums: { [atMonth]: amount },
            effect: "reducePayment",
        });

        return {
            amount,
            balanceAfter: balanceAtMonth(term, atMonth),
            reduceTerm: {
                payoffMonth: term.payoffMonth,
                monthsSaved: term.monthsSaved,
                interestSaved: baseline.totalInterest - term.totalInterest,
                monthlyPayment: paymentAfter(term),
            },
            reducePayment: {
                monthlyPayment: paymentAfter(payment),
                paymentReduction:
                    paymentAfter(baseline) - paymentAfter(payment),
                interestSaved: baseline.totalInterest - payment.totalInterest,
            },
        };
    });
}

export interface HoldingCost {
    depositRatePercent: number;
    /** Deposit interest earned over the period, after tax. */
    depositInterestNet: number;
    /** Mortgage interest the same money would have cancelled over the period. */
    mortgageInterestForgone: number;
    /** Positive when holding the cash costs money. */
    netCost: number;
}

const compound = (amount: number, annualRatePercent: number, months: number) =>
    amount * ((1 + annualRatePercent / 100 / 12) ** months - 1);

/**
 * What it costs to hold cash on deposit instead of having it in the mortgage,
 * across a range of deposit rates.
 *
 * Deposit interest is taxed and mortgage interest saved is not, so the deposit
 * rate has to beat the mortgage rate by the tax to break even.
 */
export function calculateHoldingCost(params: {
    amount: number;
    months: number;
    mortgageRatePercent: number;
    depositRatesPercent: number[];
    /** Deposit Interest Retention Tax, as a percentage. */
    dirtPercent: number;
}): HoldingCost[] {
    const {
        amount,
        months,
        mortgageRatePercent,
        depositRatesPercent,
        dirtPercent,
    } = params;
    const mortgageInterestForgone = compound(
        amount,
        mortgageRatePercent,
        months,
    );

    return depositRatesPercent.map((depositRatePercent) => {
        const depositInterestNet =
            compound(amount, depositRatePercent, months) *
            (1 - dirtPercent / 100);

        return {
            depositRatePercent,
            depositInterestNet,
            mortgageInterestForgone,
            netCost: mortgageInterestForgone - depositInterestNet,
        };
    });
}

/** The deposit rate at which holding cash costs nothing, given the tax on it. */
export function breakevenDepositRate(
    mortgageRatePercent: number,
    dirtPercent: number,
): number {
    return mortgageRatePercent / (1 - dirtPercent / 100);
}

/** One-off income after tax at the marginal rate. */
export function netOneOffIncome(
    gross: number,
    marginalTaxPercent: number,
): number {
    return gross * (1 - marginalTaxPercent / 100);
}
