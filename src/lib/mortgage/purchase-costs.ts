/**
 * Cash needed to complete a purchase, and whether the plan leaves a safe
 * buffer afterwards.
 *
 * Amounts are in euros.
 */

import type { Contingency, CostItem } from "@/lib/schemas/scenario";
import { calculateStampDuty } from "@/lib/utils/fees";

export interface ClosingCostLine {
    id: string;
    label: string;
    low: number;
    high: number;
}

export interface ClosingCostBreakdown {
    lines: ClosingCostLine[];
    /** Total using the low end of every quoted range. */
    low: number;
    /** Total using the high end of every quoted range. */
    high: number;
}

/** Convert a cost item to a low/high pair. `amountHigh` is optional. */
function toRange(item: CostItem): ClosingCostLine {
    return {
        id: item.id,
        label: item.label,
        low: item.amount,
        high: item.amountHigh ?? item.amount,
    };
}

/**
 * One-off costs at closing, with stamp duty calculated from the purchase price
 * and prepended to the supplied items.
 */
export function calculateClosingCosts(
    purchasePrice: number,
    items: CostItem[],
): ClosingCostBreakdown {
    const stampDuty = calculateStampDuty(purchasePrice);
    const lines: ClosingCostLine[] = [
        {
            id: "stamp-duty",
            label: "Stamp duty",
            low: stampDuty,
            high: stampDuty,
        },
        ...items.map(toRange),
    ];

    return {
        lines,
        low: lines.reduce((sum, line) => sum + line.low, 0),
        high: lines.reduce((sum, line) => sum + line.high, 0),
    };
}

export interface CashToCloseInput {
    purchasePrice: number;
    loanAmount: number;
    closingCosts: ClosingCostBreakdown;
}

export interface CashToClose {
    deposit: number;
    closingCostsLow: number;
    closingCostsHigh: number;
    low: number;
    high: number;
}

/** Deposit plus closing costs: the cash that has to be on the table. */
export function calculateCashToClose(input: CashToCloseInput): CashToClose {
    const deposit = Math.max(0, input.purchasePrice - input.loanAmount);

    return {
        deposit,
        closingCostsLow: input.closingCosts.low,
        closingCostsHigh: input.closingCosts.high,
        low: deposit + input.closingCosts.low,
        high: deposit + input.closingCosts.high,
    };
}

export interface ContingencyExposure {
    /** Cost if every planned item lands and no contingency fires. */
    planned: number;
    /** Probability-weighted total across all items. */
    expected: number;
    /** Cost if everything, including every contingency, lands at its high end. */
    worstCase: number;
}

/**
 * Post-purchase works, split into what is planned versus what might happen.
 *
 * `likelihood` weights the expected total; items at likelihood 1 are treated as
 * planned spend.
 */
export function calculateContingencyExposure(
    works: Contingency[],
): ContingencyExposure {
    let planned = 0;
    let expected = 0;
    let worstCase = 0;

    for (const item of works) {
        const high = item.amountHigh ?? item.amount;
        const likelihood = item.likelihood ?? 1;

        if (likelihood >= 1) planned += item.amount;
        expected += ((item.amount + high) / 2) * likelihood;
        worstCase += high;
    }

    return { planned, expected, worstCase };
}

export interface BufferAssessment {
    cashAvailable: number;
    cashToClose: number;
    postPurchaseWorks: number;
    /** Cash left once closing and works are paid for. */
    remaining: number;
    minimumBuffer: number;
    /** Negative when the buffer is breached. */
    surplus: number;
    passes: boolean;
    /** Months of saving needed to restore the buffer, or 0 if it already holds. */
    monthsToRestore: number;
}

/**
 * Check a plan against the minimum cash buffer rule.
 *
 * @param monthlySaving - Used to say how long a shortfall would take to fix.
 */
export function assessCashBuffer(params: {
    cashAvailable: number;
    cashToClose: number;
    postPurchaseWorks: number;
    minimumBuffer: number;
    monthlySaving?: number;
}): BufferAssessment {
    const {
        cashAvailable,
        cashToClose,
        postPurchaseWorks,
        minimumBuffer,
        monthlySaving = 0,
    } = params;

    const remaining = cashAvailable - cashToClose - postPurchaseWorks;
    const surplus = remaining - minimumBuffer;

    return {
        cashAvailable,
        cashToClose,
        postPurchaseWorks,
        remaining,
        minimumBuffer,
        surplus,
        passes: surplus >= 0,
        monthsToRestore:
            surplus >= 0 || monthlySaving <= 0
                ? 0
                : Math.ceil(-surplus / monthlySaving),
    };
}

export interface PriceCeilingResult {
    /** Highest price where both the buffer and the borrowing cap still hold. */
    maxPrice: number;
    /** Which rule bites first at that price. */
    bindingConstraint: "buffer" | "borrowing-cap" | "both" | "none";
    loanAtMaxPrice: number;
    depositAtMaxPrice: number;
    bufferAtMaxPrice: number;
}

/**
 * The highest purchase price that still satisfies both the minimum cash buffer
 * and the lender's borrowing cap.
 *
 * Above the cap the loan stops growing with the price, so every extra euro
 * comes straight out of cash and the buffer falls away quickly.
 */
export function findMaxAffordablePrice(params: {
    cashAvailable: number;
    minimumBuffer: number;
    borrowingCap: number;
    maxLtvPercent: number;
    /** Non-stamp-duty closing costs, in euros. */
    fixedClosingCosts: number;
    postPurchaseWorks: number;
    /** Search granularity, in euros. */
    step?: number;
    searchCeiling?: number;
}): PriceCeilingResult {
    const {
        cashAvailable,
        minimumBuffer,
        borrowingCap,
        maxLtvPercent,
        fixedClosingCosts,
        postPurchaseWorks,
        step = 500,
        searchCeiling = 2_000_000,
    } = params;

    let best = 0;
    let bestLoan = 0;
    let bestDeposit = 0;
    let bestBuffer = 0;

    for (let price = step; price <= searchCeiling; price += step) {
        const loan = Math.min(borrowingCap, (price * maxLtvPercent) / 100);
        const deposit = price - loan;
        const cashNeeded =
            deposit +
            calculateStampDuty(price) +
            fixedClosingCosts +
            postPurchaseWorks;
        const buffer = cashAvailable - cashNeeded;

        if (buffer < minimumBuffer) break;

        best = price;
        bestLoan = loan;
        bestDeposit = deposit;
        bestBuffer = buffer;
    }

    const capBinds = bestLoan >= borrowingCap - 0.5;
    const bufferBinds = bestBuffer - minimumBuffer < step;

    let bindingConstraint: PriceCeilingResult["bindingConstraint"] = "none";
    if (capBinds && bufferBinds) bindingConstraint = "both";
    else if (capBinds) bindingConstraint = "borrowing-cap";
    else if (bufferBinds) bindingConstraint = "buffer";

    return {
        maxPrice: best,
        bindingConstraint,
        loanAtMaxPrice: bestLoan,
        depositAtMaxPrice: bestDeposit,
        bufferAtMaxPrice: bestBuffer,
    };
}

export interface ValuationShortfall {
    valuation: number;
    /** Most the lender will advance: its LTV limit applied to the valuation. */
    maxLoan: number;
    /** Loan actually wanted. */
    requestedLoan: number;
    /** Extra cash needed because the loan has to shrink. Zero when it does not. */
    shortfall: number;
    /** Total deposit required at this valuation. */
    depositRequired: number;
    /** True when the planned cash still covers it. */
    coveredByPlannedCash: boolean;
}

/**
 * What a low valuation costs in cash.
 *
 * Lenders advance a share of the **lower of price and valuation**, so a
 * valuation below the agreed price does not reduce what you pay - it just
 * moves the difference onto your deposit. A large deposit absorbs this: the
 * loan only has to shrink once the lender's limit on the valuation falls below
 * the loan you wanted.
 */
export function calculateValuationShortfall(params: {
    purchasePrice: number;
    requestedLoan: number;
    maxLtvPercent: number;
    valuations: number[];
    /** Cash earmarked for the deposit, to say whether each case is covered. */
    plannedDepositCash: number;
}): ValuationShortfall[] {
    const {
        purchasePrice,
        requestedLoan,
        maxLtvPercent,
        valuations,
        plannedDepositCash,
    } = params;

    return valuations.map((valuation) => {
        const basis = Math.min(purchasePrice, valuation);
        const maxLoan = (basis * maxLtvPercent) / 100;
        const loan = Math.min(requestedLoan, maxLoan);
        const depositRequired = purchasePrice - loan;

        return {
            valuation,
            maxLoan,
            requestedLoan,
            shortfall: Math.max(0, requestedLoan - maxLoan),
            depositRequired,
            coveredByPlannedCash: depositRequired <= plannedDepositCash,
        };
    });
}

export interface ReservePosition {
    /** Cash left the day after closing. */
    afterClosing: number;
    /** After any money held back at closing has been released. */
    afterRelease: number;
    /** What is left to deploy once the emergency fund is set aside. */
    deployable: number;
}

/**
 * The cash reserve left once a purchase completes.
 *
 * Money held back by the solicitor at closing and later released counts toward
 * the reserve but not toward the cash on hand on the day, and an emergency
 * fund is not available to deploy, so the three figures are kept apart.
 */
export function calculateReserve(params: {
    cashAvailable: number;
    deposit: number;
    closingCosts: number;
    releasedAfterClosing?: number;
    emergencyFund?: number;
}): ReservePosition {
    const {
        cashAvailable,
        deposit,
        closingCosts,
        releasedAfterClosing = 0,
        emergencyFund = 0,
    } = params;

    const afterClosing = cashAvailable - deposit - closingCosts;
    const afterRelease = afterClosing + releasedAfterClosing;

    return {
        afterClosing,
        afterRelease,
        deployable: Math.max(0, afterRelease - emergencyFund),
    };
}
