/**
 * Overpayment strategy modelling: how fast a given overpayment plan pays the
 * mortgage down, when it crosses an LTV threshold, and what it costs or saves.
 *
 * This is deliberately independent of the simulate store's `RatePeriod` model
 * so it can be driven from a plain scenario file or a script. For the full
 * in-app simulation (self-build, milestones, warnings) use
 * `mortgage/simulation.ts` instead.
 *
 * Amounts are unit-agnostic: pass euros and you get euros back. Rates are
 * percentages (3.6 means 3.6%).
 */

import { calculateMonthlyPayment } from "./calculations";

/** A period at a single rate. `months: 0` means "until the end of the term". */
export interface RateSegment {
    rate: number;
    months: number;
    label?: string;
}

/**
 * Fee-free overpayment allowance.
 * - `flat`: a fixed euro amount per mortgage year (AIB's €5,000/year)
 * - `percentOfBalance`: a share of the balance at the start of each year
 * - `percentOfPayment`: a share of the scheduled monthly payment, each month,
 *   with an optional floor (BOI's "10% of the repayment or €65, whichever is
 *   greater"). Resets monthly, so it cannot be saved up for a lump sum.
 * - `unlimited`: no cap (variable rates)
 */
export type OverpaymentAllowance =
    | { type: "flat"; amount: number }
    | { type: "percentOfBalance"; percent: number }
    | { type: "percentOfPayment"; percent: number; minMonthly?: number }
    | { type: "unlimited" };

/**
 * What an overpayment buys you:
 * - `reduceTerm`: payment stays the same, the mortgage ends sooner (the default
 *   at Irish lenders, and the cheaper of the two in total interest)
 * - `reducePayment`: the payment is recalculated over the remaining original
 *   term, lowering the monthly outlay but keeping the end date
 */
export type OverpaymentEffect = "reduceTerm" | "reducePayment";

export interface AmortisationInput {
    principal: number;
    termMonths: number;
    segments: RateSegment[];
    /** Recurring monthly overpayment. */
    monthlyOverpayment?: number;
    /** Month the recurring overpayment starts (1-based). */
    overpaymentStartMonth?: number;
    /**
     * A stepped overpayment: each entry sets the monthly amount from its
     * `fromMonth` until the next entry supersedes it. Takes precedence over
     * `monthlyOverpayment` and `overpaymentStartMonth`.
     *
     * Use it when capacity changes part-way - a second income arriving, or a
     * short-term loan finishing and freeing up its payment.
     */
    overpaymentSchedule?: Array<{ fromMonth: number; monthlyAmount: number }>;
    /**
     * Last month the allowance applies - normally the end of the fixed period.
     * After it, overpayments are unconstrained: a fix that has ended carries no
     * breakage fee, which is what makes a lump sum at the review free.
     */
    allowanceEndMonth?: number;
    /**
     * A ceiling on total overpayments across the whole schedule. Use it to
     * model a fixed pot being paid in as fast as the allowance permits.
     */
    maxTotalOverpayment?: number;
    /** One-off overpayments keyed by 1-based month. */
    lumpSums?: Record<number, number>;
    allowance?: OverpaymentAllowance;
    /**
     * Cap overpayments at the fee-free allowance rather than paying the excess
     * and flagging a breach. Defaults to true.
     */
    respectAllowance?: boolean;
    effect?: OverpaymentEffect;
}

export interface AmortisationMonth {
    month: number;
    rate: number;
    openingBalance: number;
    payment: number;
    interest: number;
    principal: number;
    overpayment: number;
    closingBalance: number;
    /** Overpayment that exceeded the fee-free allowance this month. */
    overAllowance: number;
}

export interface AmortisationResult {
    months: AmortisationMonth[];
    totalInterest: number;
    totalOverpaid: number;
    /** Month the balance reaches zero. Equals `termMonths` when never overpaid. */
    payoffMonth: number;
    /** Months saved against the scheduled term. */
    monthsSaved: number;
    /** Total overpayment that exceeded the fee-free allowance. */
    totalOverAllowance: number;
    /** Scheduled payment in month one. */
    initialPayment: number;
    /** Scheduled payment in the final month. */
    finalPayment: number;
}

const CENT = 0.005;

/** Resolve which rate applies in a given 1-based month. */
export function rateForMonth(segments: RateSegment[], month: number): number {
    let start = 1;

    for (const segment of segments) {
        const end =
            segment.months === 0
                ? Number.POSITIVE_INFINITY
                : start + segment.months - 1;

        if (month >= start && month <= end) return segment.rate;
        start += segment.months;
    }

    return segments.at(-1)?.rate ?? 0;
}

/**
 * The recurring overpayment in force in a given month, from a stepped schedule.
 * Entries need not be sorted.
 */
export function overpaymentForMonth(
    schedule: Array<{ fromMonth: number; monthlyAmount: number }>,
    month: number,
): number {
    let amount = 0;
    let latest = 0;

    for (const step of schedule) {
        if (step.fromMonth <= month && step.fromMonth >= latest) {
            latest = step.fromMonth;
            amount = step.monthlyAmount;
        }
    }

    return amount;
}

/** Fee-free allowance for a mortgage year, given the balance at its start. */
export function allowanceForYear(
    allowance: OverpaymentAllowance | undefined,
    yearStartBalance: number,
): number {
    if (!allowance) return Number.POSITIVE_INFINITY;

    switch (allowance.type) {
        case "unlimited":
            return Number.POSITIVE_INFINITY;
        case "flat":
            return allowance.amount;
        case "percentOfBalance":
            return (yearStartBalance * allowance.percent) / 100;
        case "percentOfPayment":
            // Monthly, not yearly: see `allowanceForMonth`.
            return Number.POSITIVE_INFINITY;
    }
}

/**
 * Fee-free allowance for a single month under a payment-based policy, or
 * `undefined` for policies that are measured per year instead.
 */
export function allowanceForMonth(
    allowance: OverpaymentAllowance | undefined,
    scheduledPayment: number,
): number | undefined {
    if (allowance?.type !== "percentOfPayment") return undefined;

    return Math.max(
        (scheduledPayment * allowance.percent) / 100,
        allowance.minMonthly ?? 0,
    );
}

/**
 * Amortise a mortgage month by month, applying overpayments and tracking the
 * fee-free allowance.
 */
export function amortise(input: AmortisationInput): AmortisationResult {
    const {
        principal,
        termMonths,
        segments,
        monthlyOverpayment = 0,
        overpaymentStartMonth = 1,
        overpaymentSchedule,
        lumpSums = {},
        allowance,
        allowanceEndMonth,
        maxTotalOverpayment,
        respectAllowance = true,
        effect = "reduceTerm",
    } = input;

    const months: AmortisationMonth[] = [];
    let balance = principal;
    /**
     * The balance the contract would show if no overpayments had been made.
     * Rate changes reprice against this under `reduceTerm`, so a voluntary
     * overpayment is never handed back as a lower scheduled payment - which is
     * what makes the overpayment shorten the term rather than just fund a
     * cheaper month.
     */
    let scheduledBalance = principal;
    let currentRate = rateForMonth(segments, 1);
    let payment = calculateMonthlyPayment(principal, currentRate, termMonths);
    const initialPayment = payment;

    let totalInterest = 0;
    let totalOverpaid = 0;
    let totalOverAllowance = 0;
    let payoffMonth = termMonths;

    let yearAllowance = allowanceForYear(allowance, balance);
    let yearAllowanceUsed = 0;

    for (let month = 1; month <= termMonths; month++) {
        if (balance <= CENT) {
            payoffMonth = month - 1;
            break;
        }

        // Reset the fee-free allowance at the start of each mortgage year.
        if (month > 1 && (month - 1) % 12 === 0) {
            yearAllowance = allowanceForYear(allowance, balance);
            yearAllowanceUsed = 0;
        }

        // Recalculate the payment when the rate changes, over the remaining
        // scheduled term. Under `reduceTerm` this reprices the contractual
        // balance; under `reducePayment` it reprices what is actually owed.
        const monthRate = rateForMonth(segments, month);
        if (monthRate !== currentRate) {
            currentRate = monthRate;
            payment = calculateMonthlyPayment(
                effect === "reducePayment" ? balance : scheduledBalance,
                currentRate,
                termMonths - month + 1,
            );
        }

        const monthlyRate = currentRate / 100 / 12;

        // Advance the contractual schedule in step, overpayments aside.
        const scheduledInterest = scheduledBalance * monthlyRate;
        scheduledBalance = Math.max(
            0,
            scheduledBalance - (payment - scheduledInterest),
        );

        const interest = balance * monthlyRate;
        const scheduledPayment = Math.min(payment, balance + interest);
        const principalPaid = scheduledPayment - interest;

        // Requested overpayment for this month.
        const recurring = overpaymentSchedule
            ? overpaymentForMonth(overpaymentSchedule, month)
            : month >= overpaymentStartMonth
              ? monthlyOverpayment
              : 0;
        let requested = recurring + (lumpSums[month] ?? 0);
        requested = Math.min(requested, Math.max(0, balance - principalPaid));
        if (maxTotalOverpayment !== undefined) {
            requested = Math.min(
                requested,
                Math.max(0, maxTotalOverpayment - totalOverpaid),
            );
        }

        // A payment-based allowance is measured month by month; the others
        // accumulate against a yearly figure. Past the allowance's end month
        // nothing binds.
        const monthly = allowanceForMonth(allowance, payment);
        const allowanceLapsed =
            allowanceEndMonth !== undefined && month > allowanceEndMonth;
        const remainingAllowance = allowanceLapsed
            ? Number.POSITIVE_INFINITY
            : monthly !== undefined
              ? monthly
              : Math.max(0, yearAllowance - yearAllowanceUsed);
        let overpayment = requested;
        let overAllowance = 0;

        if (requested > remainingAllowance) {
            if (respectAllowance) {
                overpayment = remainingAllowance;
            } else {
                overAllowance = requested - remainingAllowance;
            }
        }

        yearAllowanceUsed += Math.min(overpayment, remainingAllowance);

        const closingBalance = Math.max(
            0,
            balance - principalPaid - overpayment,
        );

        months.push({
            month,
            rate: currentRate,
            openingBalance: balance,
            payment: scheduledPayment,
            interest,
            principal: principalPaid,
            overpayment,
            closingBalance,
            overAllowance,
        });

        totalInterest += interest;
        totalOverpaid += overpayment;
        totalOverAllowance += overAllowance;
        balance = closingBalance;

        if (balance <= CENT) {
            payoffMonth = month;
            break;
        }

        // Under `reducePayment` the schedule is rebuilt each time an
        // overpayment lands, spreading the smaller balance over the original
        // remaining term.
        if (effect === "reducePayment" && overpayment > 0) {
            payment = calculateMonthlyPayment(
                balance,
                currentRate,
                termMonths - month,
            );
        }
    }

    return {
        months,
        totalInterest,
        totalOverpaid,
        payoffMonth,
        monthsSaved: termMonths - payoffMonth,
        totalOverAllowance,
        initialPayment,
        finalPayment: months.at(-1)?.payment ?? initialPayment,
    };
}

/** Balance at the end of a given 1-based month. */
export function balanceAtMonth(
    result: AmortisationResult,
    month: number,
): number {
    if (month <= 0) return result.months[0]?.openingBalance ?? 0;
    const entry = result.months.find((m) => m.month === month);
    if (entry) return entry.closingBalance;
    // Past payoff.
    return 0;
}

/** LTV at a point in time, against a given valuation. */
export function ltvPercent(balance: number, valuation: number): number {
    if (valuation <= 0) return Number.POSITIVE_INFINITY;
    return (balance / valuation) * 100;
}

/**
 * The first month the LTV drops to or below `targetLtvPercent`.
 * Returns `undefined` if it never gets there within the schedule.
 */
export function findLtvCrossingMonth(
    result: AmortisationResult,
    valuation: number,
    targetLtvPercent: number,
): number | undefined {
    for (const month of result.months) {
        if (ltvPercent(month.closingBalance, valuation) <= targetLtvPercent) {
            return month.month;
        }
    }
    return undefined;
}

export interface LtvTargetRequest
    extends Omit<AmortisationInput, "monthlyOverpayment"> {
    valuation: number;
    targetLtvPercent: number;
    /** Reach the target by the end of this 1-based month. */
    byMonth: number;
    /**
     * Hard upper bound on the monthly overpayment, e.g. what the budget allows.
     * When set, a target that needs more than this is reported as unreachable.
     * When omitted the search grows its own bound until the target is met.
     */
    maxMonthlyOverpayment?: number;
}

export interface LtvTargetResult {
    /** Monthly overpayment needed, or `undefined` if unreachable within bounds. */
    monthlyOverpayment?: number;
    /** LTV actually achieved by `byMonth`. */
    achievedLtvPercent: number;
    balanceAtTarget: number;
    /** True if the required overpayment exceeds the fee-free allowance. */
    exceedsAllowance: boolean;
    /** Total overpaid by `byMonth`. */
    totalOverpaidByTarget: number;
    /** LTV at `byMonth` with no overpayments at all. */
    baselineLtvPercent: number;
    reachable: boolean;
}

const SOLVER_ITERATIONS = 60;

/**
 * Solve for the monthly overpayment that brings LTV to a target by a given
 * month, by bisection.
 *
 * The allowance is deliberately *not* enforced during the search
 * (`respectAllowance: false`), so the answer is the overpayment genuinely
 * required; `exceedsAllowance` then tells you whether it would attract a
 * breakage charge.
 */
export function solveMonthlyOverpaymentForLtv(
    request: LtvTargetRequest,
): LtvTargetResult {
    const { valuation, targetLtvPercent, byMonth, allowance } = request;
    const targetBalance = (valuation * targetLtvPercent) / 100;

    const run = (monthlyOverpayment: number) =>
        amortise({ ...request, monthlyOverpayment, respectAllowance: false });

    const baseline = run(0);
    const baselineBalance = balanceAtMonth(baseline, byMonth);
    const baselineLtv = ltvPercent(baselineBalance, valuation);

    const summarise = (
        overpayment: number | undefined,
        result: AmortisationResult,
        reachable: boolean,
    ): LtvTargetResult => {
        const balance = balanceAtMonth(result, byMonth);
        const totalOverpaidByTarget = result.months
            .filter((m) => m.month <= byMonth)
            .reduce((sum, m) => sum + m.overpayment, 0);
        const allowanceUsed = result.months
            .slice(0, byMonth)
            .some((m) => m.overAllowance > 0);

        return {
            monthlyOverpayment: overpayment,
            achievedLtvPercent: ltvPercent(balance, valuation),
            balanceAtTarget: balance,
            exceedsAllowance: allowance ? allowanceUsed : false,
            totalOverpaidByTarget,
            baselineLtvPercent: baselineLtv,
            reachable,
        };
    };

    // Already there without overpaying.
    if (baselineBalance <= targetBalance) {
        return summarise(0, baseline, true);
    }

    let low = 0;
    let high = request.maxMonthlyOverpayment ?? baseline.initialPayment;

    // With no caller-supplied cap, grow the bound until it reaches the target.
    if (request.maxMonthlyOverpayment === undefined) {
        let attempts = 0;
        while (
            balanceAtMonth(run(high), byMonth) > targetBalance &&
            attempts < 12
        ) {
            high *= 2;
            attempts++;
        }
    }

    const highResult = run(high);
    if (balanceAtMonth(highResult, byMonth) > targetBalance) {
        return summarise(undefined, highResult, false);
    }

    for (let i = 0; i < SOLVER_ITERATIONS; i++) {
        const mid = (low + high) / 2;
        if (balanceAtMonth(run(mid), byMonth) > targetBalance) {
            low = mid;
        } else {
            high = mid;
        }
    }

    return summarise(high, run(high), true);
}

/**
 * The single lump sum, paid in a given month, that brings LTV to a target.
 * Useful for "what would it take to switch right now".
 */
export function requiredLumpSumForLtv(
    balance: number,
    valuation: number,
    targetLtvPercent: number,
): number {
    const targetBalance = (valuation * targetLtvPercent) / 100;
    return Math.max(0, balance - targetBalance);
}
