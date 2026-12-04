import { describe, expect, it } from "vitest";
import {
    amortise,
    type RateSegment,
} from "@/lib/mortgage/overpayment-strategy";
import {
    breakevenDepositRate,
    calculateHoldingCost,
    compareLumpSumsAtMonth,
    compareReserveUses,
    netOneOffIncome,
} from "@/lib/mortgage/reserve";

/** A 30-year loan on a 4-year fix, rolling onto a dearer rate. */
const segments: RateSegment[] = [
    { rate: 3.2, months: 48 },
    { rate: 4.15, months: 0 },
];
const loan = { principal: 280_000, termMonths: 360, segments };
const FIXED = 48;

describe("compareReserveUses", () => {
    it("pays the whole reserve the month the fix ends when holding", () => {
        const [hold] = compareReserveUses({
            loan,
            reserve: 25_000,
            fixedMonths: FIXED,
        });

        expect(hold.paidDuringFix).toBe(0);
        expect(hold.paidAtEndOfFix).toBe(25_000);
        expect(hold.averageCashHeldDuringFix).toBe(25_000);
    });

    it("lets only a trickle in under a payment-based allowance", () => {
        const [, fast] = compareReserveUses({
            loan,
            reserve: 25_000,
            fixedMonths: FIXED,
            allowance: {
                type: "percentOfPayment",
                percent: 10,
                minMonthly: 65,
            },
        });
        const payment = amortise(loan).initialPayment;

        // 10% of the repayment, every month of the fix.
        expect(fast.paidDuringFix).toBeCloseTo(payment * 0.1 * FIXED, 0);
        // The rest has to wait for the fix to end.
        expect(fast.paidAtEndOfFix).toBeCloseTo(25_000 - fast.paidDuringFix, 2);
    });

    it("puts the whole reserve in at once under a balance-based allowance", () => {
        const [, fast] = compareReserveUses({
            loan,
            reserve: 25_000,
            fixedMonths: FIXED,
            allowance: { type: "percentOfBalance", percent: 10 },
        });

        expect(fast.paidDuringFix).toBeCloseTo(25_000, 2);
        expect(fast.paidAtEndOfFix).toBe(0);
    });

    it("never pays in more than the reserve", () => {
        const [, fast] = compareReserveUses({
            loan,
            reserve: 25_000,
            fixedMonths: FIXED,
            allowance: { type: "unlimited" },
        });

        expect(fast.paidDuringFix + fast.paidAtEndOfFix).toBeCloseTo(25_000, 2);
    });

    it("saves more the earlier the money goes in", () => {
        const [hold, fast] = compareReserveUses({
            loan,
            reserve: 25_000,
            fixedMonths: FIXED,
            allowance: { type: "percentOfBalance", percent: 10 },
        });

        expect(fast.interestSaved).toBeGreaterThan(hold.interestSaved);
        expect(fast.averageCashHeldDuringFix).toBeLessThan(
            hold.averageCashHeldDuringFix,
        );
    });

    it("saves less interest when part of the reserve is spent elsewhere", () => {
        const [hold, , spend] = compareReserveUses({
            loan,
            reserve: 25_000,
            fixedMonths: FIXED,
            spendElsewhere: 10_000,
        });

        expect(spend.spentElsewhere).toBe(10_000);
        expect(spend.paidAtEndOfFix).toBe(15_000);
        expect(spend.interestSaved).toBeLessThan(hold.interestSaved);
    });

    it("omits the spending strategy when nothing is spent", () => {
        const uses = compareReserveUses({
            loan,
            reserve: 25_000,
            fixedMonths: FIXED,
        });

        expect(uses.map((use) => use.id)).toEqual([
            "hold-then-lump",
            "as-fast-as-permitted",
        ]);
    });

    it("copes with spending more than the reserve", () => {
        const [, , spend] = compareReserveUses({
            loan,
            reserve: 10_000,
            fixedMonths: FIXED,
            spendElsewhere: 15_000,
        });

        expect(spend.paidAtEndOfFix).toBe(0);
        expect(spend.interestSaved).toBeCloseTo(0, 6);
    });
});

describe("compareLumpSumsAtMonth", () => {
    it("saves more with a bigger lump sum", () => {
        const [small, large] = compareLumpSumsAtMonth(
            loan,
            [10_000, 25_000],
            FIXED + 1,
        );

        expect(large.reduceTerm.interestSaved).toBeGreaterThan(
            small.reduceTerm.interestSaved,
        );
        expect(large.reduceTerm.monthsSaved).toBeGreaterThan(
            small.reduceTerm.monthsSaved,
        );
    });

    it("keeps the payment when taking the saving as a shorter term", () => {
        const baseline = amortise(loan);
        const [result] = compareLumpSumsAtMonth(loan, [20_000], FIXED + 1);

        expect(result.reduceTerm.monthlyPayment).toBeCloseTo(
            baseline.months[FIXED + 1].payment,
            2,
        );
    });

    it("cuts the payment when taking the saving monthly", () => {
        const [result] = compareLumpSumsAtMonth(loan, [20_000], FIXED + 1);

        expect(result.reducePayment.paymentReduction).toBeGreaterThan(0);
        expect(result.reducePayment.monthlyPayment).toBeLessThan(
            result.reduceTerm.monthlyPayment,
        );
    });

    it("saves less interest as a lower payment than as a shorter term", () => {
        const [result] = compareLumpSumsAtMonth(loan, [20_000], FIXED + 1);

        expect(result.reducePayment.interestSaved).toBeLessThan(
            result.reduceTerm.interestSaved,
        );
        expect(result.reducePayment.interestSaved).toBeGreaterThan(0);
    });

    it("reports the balance straight after the lump sum", () => {
        const baseline = amortise(loan);
        const [result] = compareLumpSumsAtMonth(loan, [20_000], FIXED + 1);

        expect(result.balanceAfter).toBeCloseTo(
            baseline.months[FIXED].closingBalance - 20_000,
            2,
        );
    });
});

describe("calculateHoldingCost", () => {
    const base = {
        amount: 25_000,
        months: 48,
        mortgageRatePercent: 3.2,
        dirtPercent: 33,
    };

    it("costs the full mortgage interest at a zero deposit rate", () => {
        const [result] = calculateHoldingCost({
            ...base,
            depositRatesPercent: [0],
        });

        expect(result.depositInterestNet).toBe(0);
        expect(result.netCost).toBeCloseTo(result.mortgageInterestForgone, 6);
        expect(result.netCost).toBeGreaterThan(0);
    });

    it("still costs money at a deposit rate equal to the mortgage rate", () => {
        const [result] = calculateHoldingCost({
            ...base,
            depositRatesPercent: [3.2],
        });

        // Deposit interest is taxed; mortgage interest saved is not.
        expect(result.netCost).toBeGreaterThan(0);
    });

    it("falls as the deposit rate rises", () => {
        const costs = calculateHoldingCost({
            ...base,
            depositRatesPercent: [0, 2, 3],
        }).map((result) => result.netCost);

        expect(costs).toEqual([...costs].sort((a, b) => b - a));
    });
});

describe("breakevenDepositRate", () => {
    it("grosses the mortgage rate up by the tax on deposit interest", () => {
        expect(breakevenDepositRate(3.2, 33)).toBeCloseTo(4.776, 3);
    });

    it("equals the mortgage rate with no tax", () => {
        expect(breakevenDepositRate(3.2, 0)).toBe(3.2);
    });
});

describe("netOneOffIncome", () => {
    it("takes tax off at the marginal rate", () => {
        expect(netOneOffIncome(10_000, 52)).toBe(4800);
    });

    it("returns the gross at a zero rate", () => {
        expect(netOneOffIncome(10_000, 0)).toBe(10_000);
    });
});
