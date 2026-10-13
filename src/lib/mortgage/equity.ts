/**
 * Equity build-up: what the property is worth against what is still owed.
 *
 * Equity grows from two directions at once - the balance falling and the
 * property value rising - and the second usually dominates early on, which is
 * why house price growth deserves its own assumption rather than being folded
 * into a single guess.
 *
 * Amounts are unit-agnostic. Rates are percentages (2 means 2%).
 */

import {
    type AmortisationResult,
    balanceAtMonth,
    ltvPercent,
} from "./overpayment-strategy";

export interface EquityPoint {
    year: number;
    propertyValue: number;
    balance: number;
    equity: number;
    /** Equity as a share of the property's value at that point. */
    equitySharePercent: number;
    ltvPercent: number;
}

/** Property value after a number of years of compound growth. */
export function projectPropertyValue(
    initialValue: number,
    annualGrowthPercent: number,
    years: number,
): number {
    return initialValue * (1 + annualGrowthPercent / 100) ** years;
}

/**
 * Equity at each requested year, under one house price growth assumption.
 */
export function projectEquity(params: {
    propertyValue: number;
    annualGrowthPercent: number;
    schedule: AmortisationResult;
    atYears: number[];
}): EquityPoint[] {
    const { propertyValue, annualGrowthPercent, schedule, atYears } = params;

    return atYears.map((year) => {
        const value = projectPropertyValue(
            propertyValue,
            annualGrowthPercent,
            year,
        );
        const balance = balanceAtMonth(schedule, year * 12);
        const equity = value - balance;

        return {
            year,
            propertyValue: value,
            balance,
            equity,
            equitySharePercent: value > 0 ? (equity / value) * 100 : 0,
            ltvPercent: ltvPercent(balance, value),
        };
    });
}

export interface TradeUpPosition {
    year: number;
    annualGrowthPercent: number;
    propertyValue: number;
    balance: number;
    equity: number;
    /** Equity left after selling costs. */
    netProceeds: number;
    /** Cash saved separately by this point. */
    savings: number;
    /** Net proceeds plus savings: the deposit actually available. */
    depositAvailable: number;
    /** Highest next purchase price the deposit and borrowing together support. */
    nextPurchasePower: number;
    /** Which limit sets that price. */
    nextPurchaseLimitedBy: "deposit" | "borrowing";
}

/**
 * What the equity is actually worth if you sell and buy again.
 *
 * Gross equity overstates it twice over: selling costs come off the top, and
 * the deposit that survives only stretches as far as the lender will match it.
 * Pass `maxBorrowing` or the figure is a deposit calculation masquerading as a
 * purchase price - equity stops being the binding constraint quickly, and
 * income takes over.
 */
export function projectTradeUpPosition(params: {
    propertyValue: number;
    annualGrowthPercent: number;
    schedule: AmortisationResult;
    atYears: number[];
    /** Estate agent, legal and related costs, as a percentage of the sale price. */
    sellingCostPercent: number;
    /** Max LTV on the next purchase, which sets how far the deposit stretches. */
    nextPurchaseLtvPercent: number;
    /**
     * Most the lender will advance on the next purchase. Without it the deposit
     * is treated as the only constraint, which badly overstates the price
     * reachable once equity has built up.
     */
    maxBorrowing?: number;
    /**
     * Cash saved each month alongside the mortgage, which adds to the deposit
     * on a trade-up. Leaving it out understates the position materially over a
     * five-year horizon.
     */
    monthlySaving?: number;
}): TradeUpPosition[] {
    const {
        sellingCostPercent,
        nextPurchaseLtvPercent,
        maxBorrowing,
        monthlySaving = 0,
        ...equityParams
    } = params;

    const depositShare = 1 - nextPurchaseLtvPercent / 100;

    return projectEquity(equityParams).map((point) => {
        const netProceeds =
            point.equity - (point.propertyValue * sellingCostPercent) / 100;
        const savings = monthlySaving * point.year * 12;
        const deposit = Math.max(0, netProceeds + savings);

        // What the deposit alone supports at the given LTV, against what the
        // deposit plus the lender's maximum supports.
        const byDeposit = depositShare > 0 ? deposit / depositShare : 0;
        const byBorrowing =
            maxBorrowing === undefined
                ? Number.POSITIVE_INFINITY
                : deposit + maxBorrowing;

        return {
            year: point.year,
            annualGrowthPercent: params.annualGrowthPercent,
            propertyValue: point.propertyValue,
            balance: point.balance,
            equity: point.equity,
            netProceeds,
            savings,
            depositAvailable: deposit,
            nextPurchasePower: Math.min(byDeposit, byBorrowing),
            nextPurchaseLimitedBy:
                byBorrowing < byDeposit ? "borrowing" : "deposit",
        };
    });
}
