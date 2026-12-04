/**
 * Running cost of ownership: the non-mortgage costs of living in the property
 * (heating, electricity, insurance, life cover, LPT, maintenance).
 *
 * A mortgage payment on its own understates what a house costs each month, and
 * running costs grow with inflation while a fixed mortgage payment does not.
 * These functions project running costs alongside the mortgage so the two can
 * be compared on the same timeline.
 *
 * Amounts are unit-agnostic: pass euros and you get euros back, pass cents and
 * you get cents back. Rates are percentages (2 means 2%).
 */

import type {
    RunningCostCategory,
    RunningCostItem,
} from "@/lib/schemas/scenario";

/** Normalise an item to a monthly amount. */
export function toMonthlyAmount(item: RunningCostItem): number {
    return item.frequency === "annual" ? item.amount / 12 : item.amount;
}

/** Normalise an item to an annual amount. */
export function toAnnualAmount(item: RunningCostItem): number {
    return item.frequency === "annual" ? item.amount : item.amount * 12;
}

/** Total monthly running costs at year one prices. */
export function totalMonthlyRunningCosts(items: RunningCostItem[]): number {
    return items.reduce((sum, item) => sum + toMonthlyAmount(item), 0);
}

export interface CategoryTotal {
    category: RunningCostCategory;
    monthly: number;
    annual: number;
    /** Share of total running costs, as a percentage. */
    sharePercent: number;
}

/** Break running costs down by category, largest first. */
export function summariseByCategory(items: RunningCostItem[]): CategoryTotal[] {
    const totals = new Map<RunningCostCategory, number>();

    for (const item of items) {
        const current = totals.get(item.category) ?? 0;
        totals.set(item.category, current + toMonthlyAmount(item));
    }

    const grandTotal = totalMonthlyRunningCosts(items);

    return [...totals.entries()]
        .map(([category, monthly]) => ({
            category,
            monthly,
            annual: monthly * 12,
            sharePercent: grandTotal > 0 ? (monthly / grandTotal) * 100 : 0,
        }))
        .sort((a, b) => b.monthly - a.monthly);
}

export interface RunningCostProjectionOptions {
    /** Annual inflation applied to items without their own rate, as a percentage. */
    defaultInflationRate?: number;
    /** Number of years to project. */
    years: number;
}

export interface RunningCostYear {
    /** 1-based year of ownership. */
    year: number;
    monthly: number;
    annual: number;
    /** Running total from year one through this year. */
    cumulative: number;
    byCategory: CategoryTotal[];
}

export interface RunningCostProjection {
    years: RunningCostYear[];
    /** Total running costs over the whole projection. */
    total: number;
    /** Monthly cost in year one. */
    startingMonthly: number;
    /** Monthly cost in the final projected year. */
    endingMonthly: number;
}

/**
 * Project running costs forward with inflation.
 *
 * Inflation compounds annually from year one, so year one is charged at today's
 * prices and year N at `amount * (1 + rate) ** (N - 1)`.
 */
export function projectRunningCosts(
    items: RunningCostItem[],
    options: RunningCostProjectionOptions,
): RunningCostProjection {
    const { defaultInflationRate = 0, years } = options;
    const projectedYears: RunningCostYear[] = [];
    let cumulative = 0;

    for (let year = 1; year <= years; year++) {
        const inflated = items.map((item) => {
            const rate = item.inflationRate ?? defaultInflationRate;
            const factor = (1 + rate / 100) ** (year - 1);
            return { ...item, amount: item.amount * factor };
        });

        const monthly = totalMonthlyRunningCosts(inflated);
        const annual = monthly * 12;
        cumulative += annual;

        projectedYears.push({
            year,
            monthly,
            annual,
            cumulative,
            byCategory: summariseByCategory(inflated),
        });
    }

    return {
        years: projectedYears,
        total: cumulative,
        startingMonthly: projectedYears[0]?.monthly ?? 0,
        endingMonthly: projectedYears.at(-1)?.monthly ?? 0,
    };
}

/**
 * A maintenance sinking fund sized as a share of property value per year.
 *
 * Older properties need a bigger allowance; 1% of value a year is a common rule
 * of thumb, 1.5-2% for a period property.
 */
export function maintenanceSinkingFund(
    propertyValue: number,
    percentOfValuePerYear: number,
): { monthly: number; annual: number } {
    const annual = (propertyValue * percentOfValuePerYear) / 100;
    return { monthly: annual / 12, annual };
}

export interface OwnershipCostYear {
    year: number;
    mortgage: number;
    running: number;
    total: number;
    monthlyAverage: number;
}

export interface OwnershipCostSummary {
    years: OwnershipCostYear[];
    totalMortgage: number;
    totalRunning: number;
    total: number;
    /** Share of the total that is running costs rather than mortgage. */
    runningCostSharePercent: number;
}

/**
 * Combine a mortgage's yearly cost with projected running costs to give the
 * true cost of ownership.
 *
 * @param mortgageByYear - Total mortgage paid in each year of ownership, in
 *   year order. Shorter or longer than the running cost projection is fine:
 *   years past the end of one series count as zero for that series.
 */
export function calculateOwnershipCost(
    mortgageByYear: number[],
    runningCosts: RunningCostProjection,
): OwnershipCostSummary {
    const yearCount = Math.max(
        mortgageByYear.length,
        runningCosts.years.length,
    );
    const years: OwnershipCostYear[] = [];
    let totalMortgage = 0;
    let totalRunning = 0;

    for (let index = 0; index < yearCount; index++) {
        const mortgage = mortgageByYear[index] ?? 0;
        const running = runningCosts.years[index]?.annual ?? 0;
        const total = mortgage + running;

        totalMortgage += mortgage;
        totalRunning += running;

        years.push({
            year: index + 1,
            mortgage,
            running,
            total,
            monthlyAverage: total / 12,
        });
    }

    const total = totalMortgage + totalRunning;

    return {
        years,
        totalMortgage,
        totalRunning,
        total,
        runningCostSharePercent: total > 0 ? (totalRunning / total) * 100 : 0,
    };
}

export interface AffordabilityHeadroom {
    netMonthlyIncome: number;
    mortgagePayment: number;
    runningCosts: number;
    /** Income left after housing costs. */
    headroom: number;
    /** Housing costs as a share of net income. */
    housingCostRatioPercent: number;
    /** Lenders get uncomfortable above roughly 35% of net income. */
    withinComfortableRatio: boolean;
}

const COMFORTABLE_HOUSING_RATIO_PERCENT = 35;

/**
 * How much of net income the mortgage plus running costs consume, and what is
 * left over for saving and overpayments.
 */
export function calculateAffordabilityHeadroom(
    netMonthlyIncome: number,
    mortgagePayment: number,
    runningCosts: number,
): AffordabilityHeadroom {
    const housingCosts = mortgagePayment + runningCosts;
    const ratio =
        netMonthlyIncome > 0 ? (housingCosts / netMonthlyIncome) * 100 : 0;

    return {
        netMonthlyIncome,
        mortgagePayment,
        runningCosts,
        headroom: netMonthlyIncome - housingCosts,
        housingCostRatioPercent: ratio,
        withinComfortableRatio: ratio <= COMFORTABLE_HOUSING_RATIO_PERCENT,
    };
}
