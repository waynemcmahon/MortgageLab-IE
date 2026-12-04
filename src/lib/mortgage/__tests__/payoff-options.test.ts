import { describe, expect, it } from "vitest";
import type { RateSegment } from "@/lib/mortgage/overpayment-strategy";
import { amortise } from "@/lib/mortgage/overpayment-strategy";
import {
    balanceAtYear,
    compareDepositStrategies,
    compareLumpSumTiming,
    compareOverpaymentEffects,
    compareOverpaymentLadder,
    compareOverpaymentVsInvesting,
    compareOverpaymentVsPension,
    futureValueOfMonthlyContribution,
    investmentValueAfterTax,
} from "@/lib/mortgage/payoff-options";

const TERM = 33 * 12;

/** BOI High Value 4 Year Fixed, BER C at 3.20%, rolling to the 4.15% variable. */
const boiSegments: RateSegment[] = [
    { rate: 3.2, months: 48 },
    { rate: 4.15, months: 0 },
];

const flat: RateSegment[] = [{ rate: 3.2, months: 0 }];

/** Scenario A: 80% LTV on €330,000. */
const loanA = {
    principal: 264_000,
    termMonths: TERM,
    segments: flat,
    allowance: { type: "percentOfBalance" as const, percent: 10 },
};

/** Scenario B: 90% LTV on €330,000. */
const loanB = { ...loanA, principal: 297_000 };

describe("compareOverpaymentLadder", () => {
    it("reproduces the known no-overpayment baseline", () => {
        const [zero] = compareOverpaymentLadder(loanA, [0]);

        // €264,000 at 3.20% over 33 years: ~€1,080/month, ~€163,800 interest.
        expect(zero.monthlyPayment).toBeCloseTo(1080, 0);
        expect(zero.totalInterest).toBeCloseTo(163_800, -2);
        expect(zero.interestSaved).toBe(0);
        expect(zero.monthsSaved).toBe(0);
    });

    it("saves more interest as the overpayment rises", () => {
        const ladder = compareOverpaymentLadder(loanA, [100, 200, 300, 400]);
        const savings = ladder.map((o) => o.interestSaved);

        expect(savings).toEqual([...savings].sort((a, b) => a - b));
    });

    it("matches the expected saving at €200 a month", () => {
        const [result] = compareOverpaymentLadder(loanA, [200]);

        // Roughly €44,000 saved and 8 years cut.
        expect(result.interestSaved).toBeGreaterThan(40_000);
        expect(result.interestSaved).toBeLessThan(48_000);
        expect(result.monthsSaved / 12).toBeCloseTo(8, 0);
    });

    it("gives diminishing returns per euro overpaid", () => {
        const [low, high] = compareOverpaymentLadder(loanA, [100, 400]);
        const perEuroLow = low.interestSaved / low.requested;
        const perEuroHigh = high.interestSaved / high.requested;

        expect(perEuroHigh).toBeLessThan(perEuroLow);
    });

    it("reports the amount actually applied under a tight allowance", () => {
        const [result] = compareOverpaymentLadder(
            { ...loanA, allowance: { type: "flat", amount: 1200 } },
            [400],
        );

        expect(result.applied).toBeCloseTo(100, 0);
        expect(result.cappedByAllowance).toBe(true);
    });

    it("does not flag a capped overpayment when the allowance is ample", () => {
        const [result] = compareOverpaymentLadder(loanA, [400]);

        expect(result.cappedByAllowance).toBe(false);
        expect(result.applied).toBeCloseTo(400, 0);
    });

    it("saves less on a bigger loan at the same overpayment", () => {
        const [onA] = compareOverpaymentLadder(loanA, [200]);
        const [onB] = compareOverpaymentLadder(loanB, [200]);

        expect(onB.monthsSaved).toBeLessThan(onA.monthsSaved);
        expect(onB.totalInterest).toBeGreaterThan(onA.totalInterest);
    });
});

describe("compareLumpSumTiming", () => {
    /** The realistic case: a 4-year fix rolling onto a dearer variable. */
    const loanWithRefix = { ...loanB, segments: boiSegments };

    it("saves most when paid earliest, across a rate change", () => {
        const outcomes = compareLumpSumTiming(
            loanWithRefix,
            10_000,
            [1, 2, 5, 10],
        );
        const savings = outcomes.map((o) => o.interestSaved);

        expect(savings).toEqual([...savings].sort((a, b) => b - a));
    });

    it("cuts the term from every lump sum, early or late", () => {
        const outcomes = compareLumpSumTiming(loanWithRefix, 10_000, [1, 10]);

        for (const outcome of outcomes) {
            expect(outcome.monthsSaved).toBeGreaterThan(0);
        }
    });

    it("saves most when paid earliest", () => {
        const outcomes = compareLumpSumTiming(loanB, 10_000, [1, 2, 5, 10]);
        const savings = outcomes.map((o) => o.interestSaved);

        expect(savings).toEqual([...savings].sort((a, b) => b - a));
    });

    it("prices the delay against the earliest year", () => {
        const outcomes = compareLumpSumTiming(loanB, 10_000, [1, 2, 5, 10]);

        expect(outcomes[0].costOfDelay).toBe(0);
        expect(outcomes[3].costOfDelay).toBeGreaterThan(0);
        expect(outcomes[3].costOfDelay).toBeGreaterThan(
            outcomes[1].costOfDelay,
        );
    });

    it("places the lump sum in the first month of the year given", () => {
        const [, second] = compareLumpSumTiming(loanB, 10_000, [1, 2]);

        expect(second.atYear).toBe(2);
        expect(second.applied).toBe(10_000);
    });

    it("caps a lump sum that exceeds the fee-free allowance", () => {
        const [result] = compareLumpSumTiming(
            { ...loanB, allowance: { type: "flat", amount: 5000 } },
            28_000,
            [1],
        );

        expect(result.applied).toBe(5000);
    });
});

describe("compareOverpaymentEffects", () => {
    it("costs less interest to shorten the term", () => {
        const result = compareOverpaymentEffects(loanA, 200);

        expect(result.reduceTerm.totalInterest).toBeLessThan(
            result.reducePayment.totalInterest,
        );
        expect(result.extraInterestFromReducingPayment).toBeGreaterThan(0);
    });

    it("keeps the end date when reducing the payment", () => {
        const result = compareOverpaymentEffects(loanA, 200);

        expect(result.reducePayment.payoffMonth).toBeGreaterThan(
            result.reduceTerm.payoffMonth,
        );
    });

    it("lowers the scheduled payment when reducing the payment", () => {
        const result = compareOverpaymentEffects(loanA, 200);

        expect(result.reducePayment.paymentReduction).toBeGreaterThan(0);
    });

    it("leaves both identical with no overpayment", () => {
        const result = compareOverpaymentEffects(loanA, 0);

        expect(result.extraInterestFromReducingPayment).toBeCloseTo(0, 6);
    });
});

describe("compareDepositStrategies", () => {
    const base = {
        purchasePrice: 330_000,
        borrowingCap: 330_000,
        termMonths: TERM,
        segments: flat,
        allowance: { type: "percentOfBalance" as const, percent: 10 },
        cashAvailable: 66_000,
        closingCosts: 0,
        minimumBuffer: 10_000,
    };

    const strategies = [
        { id: "a", label: "80% LTV", ltvPercent: 80 },
        { id: "b", label: "90% LTV", ltvPercent: 90 },
        {
            id: "b-lump",
            label: "90% LTV + lump at year 2",
            ltvPercent: 90,
            lumpSum: { amount: 28_000, atYear: 2 },
        },
    ];

    it("derives the loan and deposit from the LTV", () => {
        const [a, b] = compareDepositStrategies({ ...base, strategies });

        expect(a.loan).toBe(264_000);
        expect(a.deposit).toBe(66_000);
        expect(b.loan).toBe(297_000);
        expect(b.deposit).toBe(33_000);
    });

    it("leaves no buffer at 80% LTV but a healthy one at 90%", () => {
        const [a, b] = compareDepositStrategies({ ...base, strategies });

        expect(a.bufferAfterClosing).toBe(0);
        expect(a.keepsMinimumBuffer).toBe(false);
        expect(b.bufferAfterClosing).toBe(33_000);
        expect(b.keepsMinimumBuffer).toBe(true);
    });

    it("judges a lump-sum buffer at closing when no saving is assumed", () => {
        const [, , bLump] = compareDepositStrategies({ ...base, strategies });

        // €33,000 at closing, less the €28,000 lump sum.
        expect(bLump.bufferAfterClosing).toBe(33_000);
        expect(bLump.bufferAtLumpSum).toBe(5000);
        expect(bLump.keepsMinimumBuffer).toBe(false);
    });

    it("credits cash saved before the lump sum lands", () => {
        const [, , bLump] = compareDepositStrategies({
            ...base,
            monthlySaving: 1930,
            strategies,
        });

        // Twelve months of saving before the year-two lump sum.
        expect(bLump.bufferAtLumpSum).toBeCloseTo(
            33_000 + 1930 * 12 - 28_000,
            2,
        );
        expect(bLump.keepsMinimumBuffer).toBe(true);
    });

    it("reports no lump-sum buffer for a strategy without one", () => {
        const [a] = compareDepositStrategies({ ...base, strategies });

        expect(a.bufferAtLumpSum).toBeUndefined();
    });

    it("costs less interest to borrow less, all else equal", () => {
        const [a, b] = compareDepositStrategies({ ...base, strategies });

        expect(a.totalInterest).toBeLessThan(b.totalInterest);
    });

    it("recovers the gap with a lump sum", () => {
        const [, b, bLump] = compareDepositStrategies({ ...base, strategies });

        expect(bLump.totalInterest).toBeLessThan(b.totalInterest);
        expect(bLump.interestVsBest).toBeLessThan(b.interestVsBest);
    });

    it("beats the bigger deposit once a lump sum lands, because the higher payment persists", () => {
        const [a, , bLump] = compareDepositStrategies({ ...base, strategies });

        // Borrowing 90% sets a higher scheduled payment. Paying the retained
        // cash in as a lump sum cuts the balance to the 80% level while that
        // payment stays, so the loan amortises faster than it would have at 80%.
        expect(bLump.monthlyPayment).toBeGreaterThan(a.monthlyPayment);
        expect(bLump.totalInterest).toBeLessThan(a.totalInterest);
        expect(bLump.interestVsBest).toBe(0);
    });

    it("respects the borrowing cap", () => {
        const [result] = compareDepositStrategies({
            ...base,
            borrowingCap: 250_000,
            strategies: [{ id: "a", label: "90% LTV", ltvPercent: 90 }],
        });

        expect(result.loan).toBe(250_000);
    });
});

describe("futureValueOfMonthlyContribution", () => {
    it("sums contributions at a zero return", () => {
        expect(futureValueOfMonthlyContribution(100, 0, 10)).toBe(12_000);
    });

    it("grows above the plain sum at a positive return", () => {
        expect(futureValueOfMonthlyContribution(100, 5, 10)).toBeGreaterThan(
            12_000,
        );
    });
});

describe("compareOverpaymentVsPension", () => {
    const base = {
        monthlyAmount: 400,
        mortgageRate: 3.2,
        marginalReliefPercent: 40,
        years: 20,
    };

    it("grosses the contribution up by the tax relief", () => {
        const result = compareOverpaymentVsPension({
            ...base,
            expectedPensionReturnPercent: 5,
        });

        // €400 net at 40% relief buys €666.67 gross.
        expect(result.grossPensionContribution).toBeCloseTo(666.67, 2);
    });

    it("favours the pension at a realistic return", () => {
        const result = compareOverpaymentVsPension({
            ...base,
            expectedPensionReturnPercent: 5,
        });

        expect(result.pensionWins).toBe(true);
        expect(result.advantage).toBeGreaterThan(0);
    });

    it("reports a breakeven return below the mortgage rate", () => {
        const result = compareOverpaymentVsPension({
            ...base,
            expectedPensionReturnPercent: 5,
        });

        // Tax relief means the pension needs less than the mortgage rate to win.
        expect(result.breakevenReturnPercent).toBeLessThan(base.mortgageRate);
    });

    it("is return-independent when relief alone beats the mortgage", () => {
        const result = compareOverpaymentVsPension({
            ...base,
            mortgageRate: 1,
            expectedPensionReturnPercent: 0,
        });

        expect(result.breakevenReturnPercent).toBe(0);
        expect(result.pensionWins).toBe(true);
    });

    it("favours the mortgage at a high rate and poor pension return", () => {
        const result = compareOverpaymentVsPension({
            ...base,
            mortgageRate: 8,
            expectedPensionReturnPercent: 1,
        });

        expect(result.pensionWins).toBe(false);
        expect(result.advantage).toBeLessThan(0);
    });

    it("reduces the pension's edge as drawdown tax rises", () => {
        const lowTax = compareOverpaymentVsPension({
            ...base,
            expectedPensionReturnPercent: 5,
            drawdownTaxPercent: 20,
        });
        const highTax = compareOverpaymentVsPension({
            ...base,
            expectedPensionReturnPercent: 5,
            drawdownTaxPercent: 52,
        });

        expect(highTax.pensionValueNet).toBeLessThan(lowTax.pensionValueNet);
    });

    it("gives no relief uplift at a zero marginal rate", () => {
        const result = compareOverpaymentVsPension({
            ...base,
            marginalReliefPercent: 0,
            expectedPensionReturnPercent: 3.2,
            drawdownTaxPercent: 0,
        });

        expect(result.grossPensionContribution).toBe(400);
        expect(result.pensionValueNet).toBeCloseTo(result.mortgageValue, 2);
    });
});

describe("balanceAtYear", () => {
    it("reads the balance at a year boundary", () => {
        const schedule = amortise({
            principal: 297_000,
            termMonths: TERM,
            segments: boiSegments,
        });

        expect(balanceAtYear(schedule, 4)).toBeLessThan(297_000);
        expect(balanceAtYear(schedule, 4)).toBeGreaterThan(
            balanceAtYear(schedule, 5),
        );
    });
});

describe("investmentValueAfterTax", () => {
    const exitTax = {
        type: "exitTax" as const,
        ratePercent: 38,
        deemedDisposalYears: 8,
    };

    it("returns the contributions untaxed at a zero return", () => {
        const outcome = investmentValueAfterTax({
            monthlyAmount: 200,
            annualReturnPercent: 0,
            years: 10,
            tax: exitTax,
        });

        expect(outcome.contributed).toBe(24_000);
        expect(outcome.taxPaid).toBe(0);
        expect(outcome.netValue).toBeCloseTo(24_000, 6);
    });

    it("gives no relief for a loss under exit tax", () => {
        const outcome = investmentValueAfterTax({
            monthlyAmount: 200,
            annualReturnPercent: -3,
            years: 10,
            tax: exitTax,
        });

        expect(outcome.taxPaid).toBe(0);
        expect(outcome.netValue).toBeLessThan(24_000);
    });

    it("takes the exit tax rate off the gain inside the first deemed-disposal period", () => {
        const untaxed = futureValueOfMonthlyContribution(200, 6, 5);
        const outcome = investmentValueAfterTax({
            monthlyAmount: 200,
            annualReturnPercent: 6,
            years: 5,
            tax: exitTax,
        });

        expect(outcome.taxPaid).toBeCloseTo((untaxed - 12_000) * 0.38, 2);
        expect(outcome.netValue).toBeCloseTo(untaxed - outcome.taxPaid, 2);
    });

    it("loses a little more to deemed disposal than to tax at the end alone", () => {
        const base = { monthlyAmount: 200, annualReturnPercent: 6, years: 20 };
        const withDeemed = investmentValueAfterTax({ ...base, tax: exitTax });
        const atEndOnly = investmentValueAfterTax({
            ...base,
            tax: { type: "exitTax", ratePercent: 38 },
        });

        expect(withDeemed.netValue).toBeLessThan(atEndOnly.netValue);
    });

    it("applies one annual exemption under capital gains tax", () => {
        const base = { monthlyAmount: 200, annualReturnPercent: 6, years: 10 };
        const without = investmentValueAfterTax({
            ...base,
            tax: { type: "cgt", ratePercent: 33 },
        });
        const withExemption = investmentValueAfterTax({
            ...base,
            tax: { type: "cgt", ratePercent: 33, annualExemption: 1270 },
        });

        expect(without.taxPaid - withExemption.taxPaid).toBeCloseTo(
            1270 * 0.33,
            2,
        );
    });
});

describe("compareOverpaymentVsInvesting", () => {
    const base = {
        monthlyAmount: 200,
        mortgageRate: 4,
        years: 20,
        tax: {
            type: "exitTax" as const,
            ratePercent: 38,
            deemedDisposalYears: 8,
        },
    };

    it("loses to overpaying when the return only matches the mortgage rate", () => {
        const { outcomes } = compareOverpaymentVsInvesting({
            ...base,
            returnsPercent: [4],
        });

        // Same growth, but one of them is taxed.
        expect(outcomes[0].investingWins).toBe(false);
        expect(outcomes[0].advantage).toBeLessThan(0);
    });

    it("needs a return well above the mortgage rate to break even", () => {
        const { breakevenReturnPercent } = compareOverpaymentVsInvesting({
            ...base,
            returnsPercent: [],
        });

        expect(breakevenReturnPercent).toBeGreaterThan(5.5);
        expect(breakevenReturnPercent).toBeLessThan(4 / (1 - 0.38) + 0.5);
    });

    it("sits level with overpaying at the breakeven return", () => {
        const first = compareOverpaymentVsInvesting({
            ...base,
            returnsPercent: [],
        });
        const { outcomes } = compareOverpaymentVsInvesting({
            ...base,
            returnsPercent: [first.breakevenReturnPercent as number],
        });

        expect(outcomes[0].advantage).toBeCloseTo(0, 0);
    });

    it("wins at a high enough return", () => {
        const { outcomes } = compareOverpaymentVsInvesting({
            ...base,
            returnsPercent: [9],
        });

        expect(outcomes[0].investingWins).toBe(true);
    });

    it("has a lower hurdle against a cheaper mortgage", () => {
        const cheap = compareOverpaymentVsInvesting({
            ...base,
            mortgageRate: 3,
            returnsPercent: [],
        });
        const dear = compareOverpaymentVsInvesting({
            ...base,
            mortgageRate: 5,
            returnsPercent: [],
        });

        expect(cheap.breakevenReturnPercent).toBeLessThan(
            dear.breakevenReturnPercent as number,
        );
    });
});
