/**
 * Borrowing that runs alongside the mortgage - typically a short home energy
 * upgrade loan - and the combined monthly outgoing it produces.
 *
 * A short loan beside a long one makes the first years dearer and then falls
 * away, which is easy to under-budget for and easy to forget to redeploy when
 * it ends. These functions make both the squeeze and the step-down explicit.
 *
 * Amounts are unit-agnostic. Rates are percentages (2.99 means 2.99%).
 */

import { calculateMonthlyPayment } from "./calculations";

export interface SimpleLoan {
    label: string;
    principal: number;
    annualRate: number;
    termMonths: number;
    /** Month the loan starts, 1-based against the mortgage timeline. */
    startMonth?: number;
}

export interface SimpleLoanSummary {
    label: string;
    principal: number;
    annualRate: number;
    termMonths: number;
    startMonth: number;
    /** Last month a payment is due. */
    endMonth: number;
    monthlyPayment: number;
    totalRepayable: number;
    totalInterest: number;
}

/** Summarise a fixed-rate repayment loan. */
export function summariseSimpleLoan(loan: SimpleLoan): SimpleLoanSummary {
    const startMonth = loan.startMonth ?? 1;
    const monthlyPayment = calculateMonthlyPayment(
        loan.principal,
        loan.annualRate,
        loan.termMonths,
    );
    const totalRepayable = monthlyPayment * loan.termMonths;

    return {
        label: loan.label,
        principal: loan.principal,
        annualRate: loan.annualRate,
        termMonths: loan.termMonths,
        startMonth,
        endMonth: startMonth + loan.termMonths - 1,
        monthlyPayment,
        totalRepayable,
        totalInterest: totalRepayable - loan.principal,
    };
}

/** What a loan costs in a given month, or zero outside its term. */
export function paymentInMonth(loan: SimpleLoanSummary, month: number): number {
    return month >= loan.startMonth && month <= loan.endMonth
        ? loan.monthlyPayment
        : 0;
}

export interface OutgoingsMonth {
    month: number;
    /** Each named component's cost this month. */
    components: Record<string, number>;
    total: number;
}

export interface OutgoingsStep {
    /** Month the total changes. */
    month: number;
    previousTotal: number;
    newTotal: number;
    /** Negative when the outgoing falls. */
    change: number;
    reason: string;
}

export interface CombinedOutgoings {
    months: OutgoingsMonth[];
    /** Points where the total changes, with what drove each one. */
    steps: OutgoingsStep[];
    startingTotal: number;
    peakTotal: number;
    /** Total once every secondary loan has finished. */
    settledTotal: number;
}

const STEP_THRESHOLD = 0.5;

/**
 * Combine the mortgage payment, any secondary loans and fixed monthly costs
 * into a single timeline, and mark where the total steps.
 *
 * @param mortgagePaymentForMonth - The mortgage payment in a given 1-based
 *   month. Pass a function so a rate change mid-term is reflected.
 */
export function projectCombinedOutgoings(params: {
    months: number;
    mortgagePaymentForMonth: (month: number) => number;
    secondaryLoans?: SimpleLoan[];
    /** Steady costs that are not loan repayments, e.g. insurance. */
    fixedMonthlyCosts?: Record<string, number>;
}): CombinedOutgoings {
    const {
        months: horizon,
        mortgagePaymentForMonth,
        secondaryLoans = [],
        fixedMonthlyCosts = {},
    } = params;

    const loans = secondaryLoans.map(summariseSimpleLoan);
    const months: OutgoingsMonth[] = [];
    const steps: OutgoingsStep[] = [];
    let previousTotal: number | undefined;

    for (let month = 1; month <= horizon; month++) {
        const components: Record<string, number> = {
            Mortgage: mortgagePaymentForMonth(month),
            ...fixedMonthlyCosts,
        };

        for (const loan of loans) {
            const payment = paymentInMonth(loan, month);
            if (payment > 0) components[loan.label] = payment;
        }

        const total = Object.values(components).reduce(
            (sum, value) => sum + value,
            0,
        );

        if (
            previousTotal !== undefined &&
            Math.abs(total - previousTotal) > STEP_THRESHOLD
        ) {
            const ended = loans.filter((loan) => loan.endMonth === month - 1);
            const started = loans.filter((loan) => loan.startMonth === month);

            const reasons = [
                ...ended.map((loan) => `${loan.label} finished`),
                ...started.map((loan) => `${loan.label} started`),
            ];

            steps.push({
                month,
                previousTotal,
                newTotal: total,
                change: total - previousTotal,
                reason:
                    reasons.length > 0
                        ? reasons.join(", ")
                        : "mortgage payment changed",
            });
        }

        months.push({ month, components, total });
        previousTotal = total;
    }

    const totals = months.map((m) => m.total);
    const lastLoanEnd = Math.max(0, ...loans.map((loan) => loan.endMonth));
    const settled = months.find((m) => m.month > lastLoanEnd);

    return {
        months,
        steps,
        startingTotal: totals[0] ?? 0,
        peakTotal: totals.length > 0 ? Math.max(...totals) : 0,
        settledTotal: settled?.total ?? totals.at(-1) ?? 0,
    };
}

/** Average monthly outgoing over a 1-based inclusive month range. */
export function averageOutgoing(
    outgoings: CombinedOutgoings,
    fromMonth: number,
    toMonth: number,
): number {
    const slice = outgoings.months.filter(
        (m) => m.month >= fromMonth && m.month <= toMonth,
    );
    if (slice.length === 0) return 0;

    return slice.reduce((sum, m) => sum + m.total, 0) / slice.length;
}

export interface UpgradePhase {
    id: string;
    label: string;
    costLow: number;
    costHigh: number;
    /** Grant paid back after the works, which has to be funded up front. */
    grant: number;
}

export interface UpgradePhaseCost {
    id: string;
    label: string;
    grossLow: number;
    grossHigh: number;
    grant: number;
    /** Cost after the grant, floored at zero. */
    netLow: number;
    netHigh: number;
}

export interface UpgradeCostSummary {
    phases: UpgradePhaseCost[];
    grossLow: number;
    grossHigh: number;
    totalGrants: number;
    netLow: number;
    netHigh: number;
    /** Cash needed before any grant is refunded. */
    upfrontFunding: number;
}

/**
 * Cost of a phased upgrade, gross and net of grants.
 *
 * Grants are refunded after the works, so the gross figure is what has to be
 * funded and the net figure is what it finally costs. Confusing the two is how
 * an upgrade plan ends up short of cash half way through.
 */
export function summariseUpgradeCost(
    phases: UpgradePhase[],
): UpgradeCostSummary {
    const priced = phases.map((phase) => ({
        id: phase.id,
        label: phase.label,
        grossLow: phase.costLow,
        grossHigh: phase.costHigh,
        grant: phase.grant,
        netLow: Math.max(0, phase.costLow - phase.grant),
        netHigh: Math.max(0, phase.costHigh - phase.grant),
    }));

    const sum = (pick: (p: UpgradePhaseCost) => number) =>
        priced.reduce((total, phase) => total + pick(phase), 0);

    return {
        phases: priced,
        grossLow: sum((p) => p.grossLow),
        grossHigh: sum((p) => p.grossHigh),
        totalGrants: sum((p) => p.grant),
        netLow: sum((p) => p.netLow),
        netHigh: sum((p) => p.netHigh),
        upfrontFunding: sum((p) => p.grossHigh),
    };
}
