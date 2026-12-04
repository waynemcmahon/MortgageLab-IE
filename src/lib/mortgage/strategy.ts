/**
 * Product-level strategy comparison: total cost across refix-rate scenarios,
 * the value of switching, and the payback on a BER upgrade.
 *
 * Amounts are in euros, rates are percentages.
 */

import { calculateMonthlyPayment } from "./calculations";
import {
    type AmortisationResult,
    amortise,
    type OverpaymentAllowance,
    type RateSegment,
} from "./overpayment-strategy";

export interface ProductLike {
    id: string;
    lender: string;
    name: string;
    rate: number;
    followOnRate?: number;
    fixedTermYears?: number;
    overpaymentAllowance?: OverpaymentAllowance;
}

/**
 * Build the rate schedule for a product: the fixed period at the headline rate,
 * then the follow-on rate for the remainder.
 *
 * @param refixShock - Percentage points added to the follow-on rate, to model
 *   the rate environment at refix.
 */
export function buildRateSegments(
    product: ProductLike,
    termMonths: number,
    refixShock = 0,
): RateSegment[] {
    const fixedMonths = (product.fixedTermYears ?? 0) * 12;

    if (fixedMonths <= 0 || fixedMonths >= termMonths) {
        return [{ rate: product.rate, months: 0, label: `${product.name}` }];
    }

    const followOn = (product.followOnRate ?? product.rate) + refixShock;

    return [
        { rate: product.rate, months: fixedMonths, label: product.name },
        {
            rate: followOn,
            months: 0,
            label: `Follow-on @ ${followOn.toFixed(2)}%`,
        },
    ];
}

/**
 * The last month a product's overpayment allowance binds: the end of its fixed
 * period. A product with no fixed period is not constrained by an end month.
 */
export function allowanceEndMonthFor(product: ProductLike): number | undefined {
    const fixedMonths = (product.fixedTermYears ?? 0) * 12;
    return fixedMonths > 0 ? fixedMonths : undefined;
}

export interface ProductCost {
    productId: string;
    lender: string;
    name: string;
    rate: number;
    refixShock: number;
    termMonths: number;
    /** Payment during the fixed period. */
    initialMonthlyPayment: number;
    /** Payment after refix, or `undefined` for a product with no fixed period. */
    followOnMonthlyPayment?: number;
    totalRepayable: number;
    totalInterest: number;
    /** Interest as a share of the loan. */
    costOfCreditPercent: number;
    schedule: AmortisationResult;
}

/** Full cost of a product over the term, under one refix-rate assumption. */
export function calculateProductCost(params: {
    product: ProductLike;
    loanAmount: number;
    termMonths: number;
    refixShock?: number;
    monthlyOverpayment?: number;
}): ProductCost {
    const { product, loanAmount, termMonths, refixShock = 0 } = params;
    const segments = buildRateSegments(product, termMonths, refixShock);

    const schedule = amortise({
        principal: loanAmount,
        termMonths,
        segments,
        monthlyOverpayment: params.monthlyOverpayment ?? 0,
        allowance: product.overpaymentAllowance,
        allowanceEndMonth: allowanceEndMonthFor(product),
    });

    const totalRepayable = schedule.months.reduce(
        (sum, month) => sum + month.payment + month.overpayment,
        0,
    );

    // Only a product that actually refixes within the term has a follow-on
    // payment; a variable product pays one rate throughout.
    const fixedMonths = (product.fixedTermYears ?? 0) * 12;
    const hasFollowOn = fixedMonths > 0 && fixedMonths < termMonths;
    const followOnMonth = hasFollowOn
        ? schedule.months.find((m) => m.month === fixedMonths + 1)
        : undefined;

    return {
        productId: product.id,
        lender: product.lender,
        name: product.name,
        rate: product.rate,
        refixShock,
        termMonths,
        initialMonthlyPayment: schedule.initialPayment,
        followOnMonthlyPayment: followOnMonth?.payment,
        totalRepayable,
        totalInterest: schedule.totalInterest,
        costOfCreditPercent:
            loanAmount > 0 ? (schedule.totalInterest / loanAmount) * 100 : 0,
        schedule,
    };
}

export interface ShockedCost {
    refixShock: number;
    totalRepayable: number;
    totalInterest: number;
    followOnMonthlyPayment?: number;
}

export interface ProductRobustness {
    productId: string;
    lender: string;
    name: string;
    rate: number;
    fixedTermYears?: number;
    initialMonthlyPayment: number;
    byShock: ShockedCost[];
    /** Mean total repayable across the shocks - the expected cost. */
    expectedTotalRepayable: number;
    bestCaseTotalRepayable: number;
    worstCaseTotalRepayable: number;
    /** Worst minus best: how exposed the product is to the rate environment. */
    rateExposure: number;
}

/**
 * Score a product across several refix-rate scenarios.
 *
 * A longer fix costs more up front but narrows `rateExposure`; this is the
 * trade-off behind choosing a fix length.
 */
export function assessProductRobustness(params: {
    product: ProductLike;
    loanAmount: number;
    termMonths: number;
    refixShocks: number[];
}): ProductRobustness {
    const { product, loanAmount, termMonths, refixShocks } = params;

    const byShock = refixShocks.map((refixShock) => {
        const cost = calculateProductCost({
            product,
            loanAmount,
            termMonths,
            refixShock,
        });
        return {
            refixShock,
            totalRepayable: cost.totalRepayable,
            totalInterest: cost.totalInterest,
            followOnMonthlyPayment: cost.followOnMonthlyPayment,
        };
    });

    const totals = byShock.map((s) => s.totalRepayable);
    const base = calculateProductCost({ product, loanAmount, termMonths });

    return {
        productId: product.id,
        lender: product.lender,
        name: product.name,
        rate: product.rate,
        fixedTermYears: product.fixedTermYears,
        initialMonthlyPayment: base.initialMonthlyPayment,
        byShock,
        expectedTotalRepayable:
            totals.reduce((sum, t) => sum + t, 0) / (totals.length || 1),
        bestCaseTotalRepayable: Math.min(...totals),
        worstCaseTotalRepayable: Math.max(...totals),
        rateExposure: Math.max(...totals) - Math.min(...totals),
    };
}

export interface SwitchAnalysis {
    balance: number;
    remainingMonths: number;
    currentRate: number;
    newRate: number;
    currentMonthlyPayment: number;
    newMonthlyPayment: number;
    monthlySaving: number;
    /** Switching costs less any cashback. Negative means cashback covers it. */
    netSwitchingCost: number;
    /** Interest saved over the remaining term, net of switching costs. */
    netInterestSaving: number;
    /** Months for the monthly saving to repay the switching cost. */
    paybackMonths?: number;
    worthwhile: boolean;
}

/**
 * Value of switching to a new rate on the remaining balance and term.
 *
 * Assumes the term is kept the same, which is the usual switcher comparison.
 */
export function analyseSwitch(params: {
    balance: number;
    remainingMonths: number;
    currentRate: number;
    newRate: number;
    switchingCosts: number;
    cashback?: number;
}): SwitchAnalysis {
    const {
        balance,
        remainingMonths,
        currentRate,
        newRate,
        switchingCosts,
        cashback = 0,
    } = params;

    const currentMonthlyPayment = calculateMonthlyPayment(
        balance,
        currentRate,
        remainingMonths,
    );
    const newMonthlyPayment = calculateMonthlyPayment(
        balance,
        newRate,
        remainingMonths,
    );
    const monthlySaving = currentMonthlyPayment - newMonthlyPayment;
    const netSwitchingCost = switchingCosts - cashback;

    const grossSaving =
        (currentMonthlyPayment - newMonthlyPayment) * remainingMonths;

    return {
        balance,
        remainingMonths,
        currentRate,
        newRate,
        currentMonthlyPayment,
        newMonthlyPayment,
        monthlySaving,
        netSwitchingCost,
        netInterestSaving: grossSaving - netSwitchingCost,
        paybackMonths:
            monthlySaving > 0 && netSwitchingCost > 0
                ? Math.ceil(netSwitchingCost / monthlySaving)
                : monthlySaving > 0
                  ? 0
                  : undefined,
        worthwhile: grossSaving > netSwitchingCost,
    };
}

export interface GreenUpgradePayback {
    netCost: number;
    rateReduction: number;
    monthlyMortgageSaving: number;
    monthlyEnergySaving: number;
    totalMonthlySaving: number;
    /** Months for the combined saving to repay the works. */
    paybackMonths?: number;
    paybackYears?: number;
    /** Saving over the remaining term, net of the upgrade cost. */
    netSavingOverTerm: number;
    worthwhile: boolean;
}

/**
 * Payback on a BER upgrade, counting both the cheaper mortgage rate it unlocks
 * at refix and the lower energy bills.
 *
 * The energy saving is usually the larger half of the return on an E-rated
 * house, so leaving it out understates the case badly.
 */
export function calculateGreenUpgradePayback(params: {
    balanceAtRefix: number;
    remainingMonths: number;
    standardRate: number;
    rateReduction: number;
    netCost: number;
    monthlyEnergySaving?: number;
}): GreenUpgradePayback {
    const {
        balanceAtRefix,
        remainingMonths,
        standardRate,
        rateReduction,
        netCost,
        monthlyEnergySaving = 0,
    } = params;

    const standardPayment = calculateMonthlyPayment(
        balanceAtRefix,
        standardRate,
        remainingMonths,
    );
    const greenPayment = calculateMonthlyPayment(
        balanceAtRefix,
        Math.max(0, standardRate - rateReduction),
        remainingMonths,
    );

    const monthlyMortgageSaving = standardPayment - greenPayment;
    const totalMonthlySaving = monthlyMortgageSaving + monthlyEnergySaving;
    const paybackMonths =
        totalMonthlySaving > 0
            ? Math.ceil(netCost / totalMonthlySaving)
            : undefined;

    return {
        netCost,
        rateReduction,
        monthlyMortgageSaving,
        monthlyEnergySaving,
        totalMonthlySaving,
        paybackMonths,
        paybackYears:
            paybackMonths !== undefined ? paybackMonths / 12 : undefined,
        netSavingOverTerm: totalMonthlySaving * remainingMonths - netCost,
        worthwhile:
            paybackMonths !== undefined && paybackMonths <= remainingMonths,
    };
}
