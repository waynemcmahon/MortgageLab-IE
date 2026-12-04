import { describe, expect, it } from "vitest";
import { calculateMonthlyPayment } from "@/lib/mortgage/calculations";
import {
    allowanceForMonth,
    allowanceForYear,
    amortise,
    balanceAtMonth,
    findLtvCrossingMonth,
    ltvPercent,
    overpaymentForMonth,
    type RateSegment,
    rateForMonth,
    requiredLumpSumForLtv,
    solveMonthlyOverpaymentForLtv,
} from "@/lib/mortgage/overpayment-strategy";

const LOAN = 297_000;
const TERM = 33 * 12;

/** AIB Higher Value 4 Year Fixed at 3.60%, rolling to the 4.15% variable. */
const aibHighValue: RateSegment[] = [
    { rate: 3.6, months: 48 },
    { rate: 4.15, months: 0 },
];

const flatRate: RateSegment[] = [{ rate: 3.6, months: 0 }];

describe("rateForMonth", () => {
    it("returns the rate for the active segment", () => {
        expect(rateForMonth(aibHighValue, 1)).toBe(3.6);
        expect(rateForMonth(aibHighValue, 48)).toBe(3.6);
        expect(rateForMonth(aibHighValue, 49)).toBe(4.15);
    });

    it("treats a zero-month segment as running to the end", () => {
        expect(rateForMonth(aibHighValue, TERM)).toBe(4.15);
    });

    it("falls back to the last segment past the end", () => {
        expect(rateForMonth([{ rate: 3.6, months: 12 }], 500)).toBe(3.6);
    });
});

describe("allowanceForYear", () => {
    it("treats a missing allowance as unlimited", () => {
        expect(allowanceForYear(undefined, 100_000)).toBe(
            Number.POSITIVE_INFINITY,
        );
    });

    it("returns a flat allowance unchanged", () => {
        expect(allowanceForYear({ type: "flat", amount: 5000 }, 100_000)).toBe(
            5000,
        );
    });

    it("scales a percentage allowance with the balance", () => {
        expect(
            allowanceForYear(
                { type: "percentOfBalance", percent: 10 },
                250_000,
            ),
        ).toBe(25_000);
    });
});

describe("amortise", () => {
    it("matches the standard payment formula with no overpayments", () => {
        const result = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: flatRate,
        });

        expect(result.initialPayment).toBeCloseTo(
            calculateMonthlyPayment(LOAN, 3.6, TERM),
            2,
        );
        expect(result.payoffMonth).toBe(TERM);
        expect(result.monthsSaved).toBe(0);
    });

    it("clears the balance by the end of the term", () => {
        const result = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: aibHighValue,
        });

        expect(result.months.at(-1)?.closingBalance).toBeLessThan(0.01);
    });

    it("recalculates the payment when the rate changes", () => {
        const result = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: aibHighValue,
        });

        const beforeRefix = result.months[47];
        const afterRefix = result.months[48];

        expect(beforeRefix.rate).toBe(3.6);
        expect(afterRefix.rate).toBe(4.15);
        expect(afterRefix.payment).toBeGreaterThan(beforeRefix.payment);
    });

    it("shortens the term when overpaying", () => {
        const base = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: flatRate,
        });
        const overpaid = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: flatRate,
            monthlyOverpayment: 400,
        });

        expect(overpaid.payoffMonth).toBeLessThan(base.payoffMonth);
        expect(overpaid.monthsSaved).toBeGreaterThan(0);
        expect(overpaid.totalInterest).toBeLessThan(base.totalInterest);
    });

    it("caps overpayments at a flat annual allowance", () => {
        const result = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: flatRate,
            monthlyOverpayment: 1000,
            allowance: { type: "flat", amount: 5000 },
        });

        const firstYear = result.months.slice(0, 12);
        const paidInYearOne = firstYear.reduce((s, m) => s + m.overpayment, 0);

        expect(paidInYearOne).toBeCloseTo(5000, 2);
    });

    it("resets the allowance each mortgage year", () => {
        const result = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: flatRate,
            monthlyOverpayment: 1000,
            allowance: { type: "flat", amount: 5000 },
        });

        const secondYear = result.months.slice(12, 24);
        const paidInYearTwo = secondYear.reduce((s, m) => s + m.overpayment, 0);

        expect(paidInYearTwo).toBeCloseTo(5000, 2);
    });

    it("flags the excess instead of capping when respectAllowance is false", () => {
        const result = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: flatRate,
            monthlyOverpayment: 1000,
            allowance: { type: "flat", amount: 5000 },
            respectAllowance: false,
        });

        const paidInYearOne = result.months
            .slice(0, 12)
            .reduce((s, m) => s + m.overpayment, 0);

        expect(paidInYearOne).toBeCloseTo(12_000, 2);
        expect(result.totalOverAllowance).toBeGreaterThan(0);
    });

    it("does not hand an overpayment back as a lower payment at a rate change", () => {
        // Regression: repricing the overpaid balance at the refix would reset
        // the loan to the full term, so an early lump sum saved less than a
        // late one. The scheduled payment must not fall because of it.
        const noOverpayment = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: aibHighValue,
        });
        const withLumpSum = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: aibHighValue,
            lumpSums: { 13: 20_000 },
        });

        const paymentAfterRefix = (result: typeof noOverpayment) =>
            result.months.find((m) => m.month === 49)?.payment ?? 0;

        expect(paymentAfterRefix(withLumpSum)).toBeCloseTo(
            paymentAfterRefix(noOverpayment),
            2,
        );
        expect(withLumpSum.monthsSaved).toBeGreaterThan(0);
    });

    it("saves more from an earlier lump sum, across a rate change", () => {
        const saving = (atMonth: number) => {
            const base = amortise({
                principal: LOAN,
                termMonths: TERM,
                segments: aibHighValue,
            });
            const result = amortise({
                principal: LOAN,
                termMonths: TERM,
                segments: aibHighValue,
                lumpSums: { [atMonth]: 10_000 },
            });
            return base.totalInterest - result.totalInterest;
        };

        // Year 1, 2, 5 and 10 - straddling the month-48 refix.
        const savings = [1, 13, 49, 109].map(saving);

        expect(savings).toEqual([...savings].sort((a, b) => b - a));
    });

    it("applies lump sums in the month given", () => {
        const result = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: flatRate,
            lumpSums: { 13: 20_000 },
        });

        expect(result.months[12].overpayment).toBe(20_000);
        expect(result.months[11].overpayment).toBe(0);
    });

    it("delays a recurring overpayment until its start month", () => {
        const result = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: flatRate,
            monthlyOverpayment: 500,
            overpaymentStartMonth: 25,
        });

        expect(result.months[23].overpayment).toBe(0);
        expect(result.months[24].overpayment).toBe(500);
    });

    it("steps the overpayment up on a schedule", () => {
        const result = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: flatRate,
            overpaymentSchedule: [
                { fromMonth: 1, monthlyAmount: 200 },
                { fromMonth: 13, monthlyAmount: 700 },
            ],
        });

        expect(result.months[0].overpayment).toBe(200);
        expect(result.months[11].overpayment).toBe(200);
        expect(result.months[12].overpayment).toBe(700);
    });

    it("overrides monthlyOverpayment when a schedule is given", () => {
        const result = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: flatRate,
            monthlyOverpayment: 999,
            overpaymentSchedule: [{ fromMonth: 1, monthlyAmount: 100 }],
        });

        expect(result.months[0].overpayment).toBe(100);
    });

    it("overpays nothing before the schedule's first step", () => {
        const result = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: flatRate,
            overpaymentSchedule: [{ fromMonth: 25, monthlyAmount: 500 }],
        });

        expect(result.months[23].overpayment).toBe(0);
        expect(result.months[24].overpayment).toBe(500);
    });

    it("brings the payoff forward when capacity steps up", () => {
        const steady = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: flatRate,
            monthlyOverpayment: 200,
        });
        const stepped = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: flatRate,
            overpaymentSchedule: [
                { fromMonth: 1, monthlyAmount: 200 },
                { fromMonth: 13, monthlyAmount: 700 },
            ],
        });

        expect(stepped.payoffMonth).toBeLessThan(steady.payoffMonth);
    });

    it("lowers the payment instead of the term under reducePayment", () => {
        const reduceTerm = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: flatRate,
            monthlyOverpayment: 400,
            effect: "reduceTerm",
        });
        const reducePayment = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: flatRate,
            monthlyOverpayment: 400,
            effect: "reducePayment",
        });

        expect(reducePayment.finalPayment).toBeLessThan(
            reducePayment.initialPayment,
        );
        // Keeping the term costs more interest than ending early.
        expect(reducePayment.totalInterest).toBeGreaterThan(
            reduceTerm.totalInterest,
        );
    });

    it("never overpays past the remaining balance", () => {
        const result = amortise({
            principal: 10_000,
            termMonths: 24,
            segments: flatRate,
            monthlyOverpayment: 50_000,
        });

        expect(result.months.at(-1)?.closingBalance).toBe(0);
        expect(result.totalOverpaid).toBeLessThan(10_000);
    });
});

describe("ltvPercent", () => {
    it("computes LTV against a valuation", () => {
        expect(ltvPercent(240_000, 300_000)).toBe(80);
    });

    it("guards against a zero valuation", () => {
        expect(ltvPercent(100, 0)).toBe(Number.POSITIVE_INFINITY);
    });
});

describe("findLtvCrossingMonth", () => {
    it("finds the first month at or below the target", () => {
        const result = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: aibHighValue,
        });
        const month = findLtvCrossingMonth(result, 330_000, 80);

        expect(month).toBeDefined();
        expect(
            ltvPercent(balanceAtMonth(result, month as number), 330_000),
        ).toBeLessThanOrEqual(80);
    });

    it("crosses later against a lower valuation", () => {
        const result = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: aibHighValue,
        });

        const atFullPrice = findLtvCrossingMonth(result, 330_000, 80) as number;
        const atLowValuation = findLtvCrossingMonth(
            result,
            250_000,
            80,
        ) as number;

        expect(atLowValuation).toBeGreaterThan(atFullPrice);
    });

    it("returns undefined when the valuation is unknown", () => {
        const result = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: flatRate,
        });

        expect(findLtvCrossingMonth(result, 0, 80)).toBeUndefined();
    });
});

describe("requiredLumpSumForLtv", () => {
    it("returns the gap to the target balance", () => {
        expect(requiredLumpSumForLtv(280_000, 300_000, 80)).toBe(40_000);
    });

    it("returns zero when already below the target", () => {
        expect(requiredLumpSumForLtv(200_000, 300_000, 80)).toBe(0);
    });
});

describe("solveMonthlyOverpaymentForLtv", () => {
    it("finds an overpayment that lands on the target", () => {
        const result = solveMonthlyOverpaymentForLtv({
            principal: LOAN,
            termMonths: TERM,
            segments: aibHighValue,
            valuation: 330_000,
            targetLtvPercent: 80,
            byMonth: 36,
        });

        expect(result.reachable).toBe(true);
        expect(result.monthlyOverpayment).toBeGreaterThan(0);
        expect(result.achievedLtvPercent).toBeCloseTo(80, 1);
    });

    it("returns zero when the target is met without overpaying", () => {
        const result = solveMonthlyOverpaymentForLtv({
            principal: LOAN,
            termMonths: TERM,
            segments: aibHighValue,
            valuation: 500_000,
            targetLtvPercent: 80,
            byMonth: 36,
        });

        expect(result.monthlyOverpayment).toBe(0);
        expect(result.reachable).toBe(true);
    });

    it("reports the target as unreachable within the caller's budget", () => {
        const result = solveMonthlyOverpaymentForLtv({
            principal: LOAN,
            termMonths: TERM,
            segments: aibHighValue,
            valuation: 100_000,
            targetLtvPercent: 80,
            byMonth: 3,
            maxMonthlyOverpayment: 1000,
        });

        expect(result.reachable).toBe(false);
        expect(result.monthlyOverpayment).toBeUndefined();
    });

    it("flags when the required overpayment breaches the allowance", () => {
        const result = solveMonthlyOverpaymentForLtv({
            principal: LOAN,
            termMonths: TERM,
            segments: aibHighValue,
            valuation: 280_000,
            targetLtvPercent: 80,
            byMonth: 36,
            allowance: { type: "flat", amount: 5000 },
        });

        expect(result.reachable).toBe(true);
        expect(result.exceedsAllowance).toBe(true);
    });

    it("needs a bigger overpayment against a lower valuation", () => {
        const base = {
            principal: LOAN,
            termMonths: TERM,
            segments: aibHighValue,
            targetLtvPercent: 80,
            byMonth: 60,
        };
        const high = solveMonthlyOverpaymentForLtv({
            ...base,
            valuation: 330_000,
        });
        const low = solveMonthlyOverpaymentForLtv({
            ...base,
            valuation: 250_000,
        });

        expect(low.monthlyOverpayment).toBeGreaterThan(
            high.monthlyOverpayment as number,
        );
    });

    it("reports the do-nothing LTV as a baseline", () => {
        const result = solveMonthlyOverpaymentForLtv({
            principal: LOAN,
            termMonths: TERM,
            segments: aibHighValue,
            valuation: 330_000,
            targetLtvPercent: 80,
            byMonth: 36,
        });

        expect(result.baselineLtvPercent).toBeGreaterThan(80);
        expect(result.baselineLtvPercent).toBeLessThan(90);
    });
});

describe("overpaymentForMonth", () => {
    const schedule = [
        { fromMonth: 1, monthlyAmount: 200 },
        { fromMonth: 13, monthlyAmount: 700 },
        { fromMonth: 61, monthlyAmount: 1000 },
    ];

    it("returns the amount in force for the month", () => {
        expect(overpaymentForMonth(schedule, 1)).toBe(200);
        expect(overpaymentForMonth(schedule, 12)).toBe(200);
        expect(overpaymentForMonth(schedule, 13)).toBe(700);
        expect(overpaymentForMonth(schedule, 60)).toBe(700);
        expect(overpaymentForMonth(schedule, 61)).toBe(1000);
    });

    it("returns zero before the first step", () => {
        expect(
            overpaymentForMonth([{ fromMonth: 13, monthlyAmount: 500 }], 12),
        ).toBe(0);
    });

    it("does not require the schedule to be sorted", () => {
        const unsorted = [
            { fromMonth: 61, monthlyAmount: 1000 },
            { fromMonth: 1, monthlyAmount: 200 },
            { fromMonth: 13, monthlyAmount: 700 },
        ];

        expect(overpaymentForMonth(unsorted, 20)).toBe(700);
    });

    it("returns zero for an empty schedule", () => {
        expect(overpaymentForMonth([], 10)).toBe(0);
    });
});

describe("allowanceForMonth", () => {
    it("is undefined for yearly policies", () => {
        expect(allowanceForMonth({ type: "flat", amount: 5000 }, 1200)).toBe(
            undefined,
        );
        expect(allowanceForMonth(undefined, 1200)).toBe(undefined);
    });

    it("takes a share of the scheduled payment", () => {
        expect(
            allowanceForMonth({ type: "percentOfPayment", percent: 10 }, 1200),
        ).toBe(120);
    });

    it("applies the floor when the share is smaller", () => {
        expect(
            allowanceForMonth(
                { type: "percentOfPayment", percent: 10, minMonthly: 65 },
                400,
            ),
        ).toBe(65);
    });
});

describe("amortise with a payment-based allowance", () => {
    const allowance = {
        type: "percentOfPayment" as const,
        percent: 10,
        minMonthly: 65,
    };

    it("caps every month at a share of the repayment", () => {
        const result = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: flatRate,
            monthlyOverpayment: 500,
            allowance,
        });

        expect(result.months[0].overpayment).toBeCloseTo(
            result.initialPayment * 0.1,
            2,
        );
        expect(result.months[30].overpayment).toBeCloseTo(
            result.initialPayment * 0.1,
            2,
        );
    });

    it("does not let the allowance accumulate for a lump sum", () => {
        const result = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: flatRate,
            lumpSums: { 12: 20_000 },
            allowance,
        });

        // Eleven unused months buy nothing: month 12 is capped like any other.
        expect(result.months[11].overpayment).toBeCloseTo(
            result.initialPayment * 0.1,
            2,
        );
    });

    it("flags the excess when the allowance is not respected", () => {
        const result = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: flatRate,
            lumpSums: { 12: 20_000 },
            allowance,
            respectAllowance: false,
        });

        expect(result.months[11].overpayment).toBe(20_000);
        expect(result.totalOverAllowance).toBeCloseTo(
            20_000 - result.initialPayment * 0.1,
            2,
        );
    });
});

describe("amortise with an allowance that ends with the fix", () => {
    it("stops capping once the end month has passed", () => {
        const result = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: aibHighValue,
            lumpSums: { 48: 20_000, 49: 20_000 },
            allowance: { type: "flat", amount: 5000 },
            allowanceEndMonth: 48,
        });

        expect(result.months[47].overpayment).toBe(5000);
        expect(result.months[48].overpayment).toBe(20_000);
    });

    it("keeps capping for the whole term when no end month is given", () => {
        const result = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: aibHighValue,
            lumpSums: { 49: 20_000 },
            allowance: { type: "flat", amount: 5000 },
        });

        expect(result.months[48].overpayment).toBe(5000);
    });
});

describe("amortise with a ceiling on total overpayments", () => {
    it("stops overpaying once the pot is spent", () => {
        const result = amortise({
            principal: LOAN,
            termMonths: TERM,
            segments: flatRate,
            monthlyOverpayment: 1000,
            maxTotalOverpayment: 2500,
        });

        expect(result.months[0].overpayment).toBe(1000);
        expect(result.months[2].overpayment).toBe(500);
        expect(result.months[3].overpayment).toBe(0);
        expect(result.totalOverpaid).toBe(2500);
    });
});
