/**
 * The household's one mortgage, as facts derived from a scenario: the loan,
 * its fix, the allowance, and where it stands on a given day.
 *
 * The loan is the one the report treats as the base case: the first available
 * product, the first term option, and the loan as offered (or as derived from
 * the planned LTV and the borrowing cap). "Today" is always a parameter so the
 * functions stay pure and testable.
 */

import { calculateMonthlyPayment } from "@/lib/mortgage/calculations";
import {
    amortise,
    balanceAtMonth,
    ltvPercent,
    type OverpaymentAllowance,
    type RateSegment,
} from "@/lib/mortgage/overpayment-strategy";
import { toMonthlyAmount } from "@/lib/mortgage/running-costs";
import { buildRateSegments, type ProductLike } from "@/lib/mortgage/strategy";
import { euro } from "@/lib/scenario/format";
import type {
    BorrowingScenario,
    ProductScenario,
    RunningCostItem,
    Scenario,
} from "@/lib/schemas/scenario";
import {
    addMonths,
    formatYearMonth,
    monthsBetween,
    parseYearMonth,
    type YearMonth,
    yearMonthOf,
} from "./dates";

export function toProductLike(product: ProductScenario): ProductLike {
    return {
        id: product.id,
        lender: product.lender,
        name: product.name,
        rate: product.rate,
        followOnRate: product.followOnRate,
        fixedTermYears: product.fixedTermYears,
        overpaymentAllowance: product.overpaymentAllowance as
            | OverpaymentAllowance
            | undefined,
    };
}

/** The product treated as the mortgage: the first available one. */
export function pickBaseProduct(
    scenario: Scenario,
): ProductScenario | undefined {
    return scenario.products.find((p) => p.available) ?? scenario.products[0];
}

/**
 * The loan at a given price: as offered when a loan offer fixes it, otherwise
 * the planned (or maximum) LTV, capped by the lender's borrowing limit.
 */
export function loanForPrice(
    borrowing: BorrowingScenario,
    price: number,
): { loan: number; capped: boolean } {
    const ltv = borrowing.plannedLtvPercent ?? borrowing.maxLtvPercent;
    const byLtv = borrowing.loanAmount ?? (price * ltv) / 100;
    const loan = Math.min(byLtv, borrowing.borrowingCap);
    return { loan, capped: loan < byLtv - 0.5 };
}

/** True when the allowance lets nothing in fee-free. */
export function allowanceIsNil(
    allowance: OverpaymentAllowance | undefined,
): boolean {
    switch (allowance?.type) {
        case "flat":
            return allowance.amount === 0;
        case "percentOfBalance":
            return allowance.percent === 0;
        case "percentOfPayment":
            return allowance.percent === 0 && !allowance.minMonthly;
        default:
            return false;
    }
}

export function describeAllowance(
    allowance: OverpaymentAllowance | undefined,
): string {
    if (!allowance) return "not specified";

    switch (allowance.type) {
        case "flat":
            return allowance.amount === 0
                ? "none"
                : `${euro(allowance.amount)} per year (${euro(allowance.amount / 12)}/month)`;
        case "percentOfBalance":
            return `${allowance.percent}% of balance per year`;
        case "percentOfPayment":
            return (
                `${allowance.percent}% of the monthly repayment` +
                (allowance.minMonthly
                    ? ` or ${euro(allowance.minMonthly)}, whichever is greater`
                    : "")
            );
        case "unlimited":
            return "unlimited";
    }
}

export interface MortgageFacts {
    lender: string;
    productName: string;
    principal: number;
    termMonths: number;
    /** The rate now: the fixed rate, or the variable rate with no fix. */
    rate: number;
    /** Length of the fix; 0 for a variable product. */
    fixedMonths: number;
    /** The rate assumed once the fix ends. */
    followOnRate: number;
    /** Fee-free overpayment allowance during the fix. */
    allowance?: OverpaymentAllowance;
    /** Scheduled payment in month one. */
    scheduledPayment: number;
    quotedMonthlyPayment?: number;
    propertyPrice: number;
    ltvAtDrawdownPercent: number;
    drawdown?: YearMonth;
    /** LTV to aim for at the refix, or `null` when none is set. */
    switchingLtvPercent: number | null;
    /** Rate assumed available once the LTV target is reached. */
    switchTargetRate?: number;
}

/** The mortgage a scenario describes, or `undefined` with no products. */
export function getMortgageFacts(
    scenario: Scenario,
): MortgageFacts | undefined {
    const product = pickBaseProduct(scenario);
    if (!product) return undefined;

    const termMonths = scenario.borrowing.termYearsOptions[0] * 12;
    const propertyPrice = scenario.property.purchasePrice;
    const { loan } = loanForPrice(scenario.borrowing, propertyPrice);
    const fixedYears = product.fixedTermYears ?? 0;
    // A fix as long as the term is just a fixed-rate loan with no refix.
    const fixedMonths = fixedYears * 12 < termMonths ? fixedYears * 12 : 0;

    return {
        lender: product.lender,
        productName: product.name,
        principal: loan,
        termMonths,
        rate: product.rate,
        fixedMonths,
        followOnRate: product.followOnRate ?? product.rate,
        allowance: toProductLike(product).overpaymentAllowance,
        scheduledPayment: calculateMonthlyPayment(
            loan,
            product.rate,
            termMonths,
        ),
        quotedMonthlyPayment: product.quotedMonthlyPayment,
        propertyPrice,
        ltvAtDrawdownPercent: ltvPercent(loan, propertyPrice),
        drawdown: parseYearMonth(scenario.borrowing.drawdownDate),
        switchingLtvPercent: scenario.borrowing.switchingLtvPercent,
        switchTargetRate: scenario.assumptions.switchTargetRate,
    };
}

/** The loan as `amortise()` takes it, at a given rate after the fix. */
export function loanInput(
    facts: MortgageFacts,
    rateAfterFix = facts.followOnRate,
): { principal: number; termMonths: number; segments: RateSegment[] } {
    return {
        principal: facts.principal,
        termMonths: facts.termMonths,
        segments: buildRateSegments(
            {
                id: "loan",
                lender: facts.lender,
                name: facts.productName,
                rate: facts.rate,
                followOnRate: rateAfterFix,
                fixedTermYears: facts.fixedMonths / 12,
            },
            facts.termMonths,
        ),
    };
}

/** The calendar month mortgage month N ends in, when the drawdown is known. */
export function dateForMonth(
    facts: MortgageFacts,
    month: number,
): YearMonth | undefined {
    return facts.drawdown ? addMonths(facts.drawdown, month) : undefined;
}

/** "December 2030" with a drawdown date, otherwise "year 4". */
export function describeMonth(facts: MortgageFacts, month: number): string {
    const date = dateForMonth(facts, month);
    return date
        ? formatYearMonth(date)
        : `year ${Math.max(1, Math.ceil(month / 12))}`;
}

/**
 * Mortgage months completed by `today`: 0 in the month of drawdown, negative
 * before it. `undefined` without a drawdown date.
 */
export function monthsElapsed(
    facts: MortgageFacts,
    today: Date,
): number | undefined {
    return facts.drawdown
        ? monthsBetween(facts.drawdown, yearMonthOf(today))
        : undefined;
}

/**
 * The month a plan starts from: what has already been repaid is history.
 * 0 without a drawdown date or before drawdown; never past the term.
 */
export function planStartMonth(facts: MortgageFacts, today: Date): number {
    const elapsed = monthsElapsed(facts, today) ?? 0;
    return Math.min(facts.termMonths, Math.max(0, elapsed));
}

export type PositionToday =
    | { status: "undated" }
    | { status: "not-drawn"; monthsUntilDrawdown: number }
    | {
          status: "repaying" | "repaid";
          monthsElapsed: number;
          balance: number;
          capitalRepaid: number;
          interestPaid: number;
          ltvPercent: number;
          /** 0 once the fix has ended, or with no fix. */
          monthsLeftOnFix: number;
          monthsLeftOnTerm: number;
      };

/**
 * Where the mortgage stands today, on the scheduled repayments. Overpayments
 * already made are not known to the scenario, so they are not counted.
 */
export function getPositionToday(
    facts: MortgageFacts,
    today: Date,
): PositionToday {
    const elapsed = monthsElapsed(facts, today);
    if (elapsed === undefined) return { status: "undated" };
    if (elapsed < 0) {
        return { status: "not-drawn", monthsUntilDrawdown: -elapsed };
    }

    const month = Math.min(elapsed, facts.termMonths);
    const schedule = amortise(loanInput(facts));
    const balance = balanceAtMonth(schedule, month);
    const interestPaid = schedule.months
        .filter((m) => m.month <= month)
        .reduce((sum, m) => sum + m.interest, 0);

    return {
        status: month >= facts.termMonths ? "repaid" : "repaying",
        monthsElapsed: month,
        balance,
        capitalRepaid: facts.principal - balance,
        interestPaid,
        ltvPercent: ltvPercent(balance, facts.propertyPrice),
        monthsLeftOnFix: Math.max(0, facts.fixedMonths - month),
        monthsLeftOnTerm: facts.termMonths - month,
    };
}

export interface HouseCostLine {
    id: string;
    label: string;
    monthly: number;
    /** From a policy, bill or loan offer rather than estimated. */
    confirmed: boolean;
}

export interface HouseCost {
    payment: number;
    lines: HouseCostLine[];
    runningCosts: number;
    total: number;
    hasEstimates: boolean;
}

/** The monthly cost of the house: the repayment plus running costs. */
export function monthlyHouseCost(
    payment: number,
    items: RunningCostItem[],
): HouseCost {
    const lines = items.map((item) => ({
        id: item.id,
        label: item.label,
        monthly: toMonthlyAmount(item),
        confirmed: item.confirmed ?? false,
    }));
    const runningCosts = lines.reduce((sum, line) => sum + line.monthly, 0);

    return {
        payment,
        lines,
        runningCosts,
        total: payment + runningCosts,
        hasEstimates: lines.some((line) => !line.confirmed),
    };
}
