import { describe, expect, it } from "vitest";
import { amortise } from "@/lib/mortgage/overpayment-strategy";
import { loanInput } from "../facts";
import { assessLtvTarget, houseValueAt, simulatePlan } from "../simulate";
import { makeFacts, nothingSettings, TODAY } from "./fixtures";

describe("simulatePlan", () => {
    describe("with nothing in the plan", () => {
        it.each([
            "reduceTerm",
            "reducePayment",
        ] as const)("equals the baseline (%s)", (lumpSumEffect) => {
            const result = simulatePlan(
                makeFacts(),
                nothingSettings({ lumpSumEffect }),
                TODAY,
            );

            expect(result.interestSaved).toBeCloseTo(0, 6);
            expect(result.monthsSaved).toBe(0);
            expect(result.payoffMonth).toBe(360);
            expect(result.lumpSum).toBe(0);
            expect(result.totalOverpaid).toBe(0);
            expect(result.paymentAfterRefix).toBeCloseTo(
                result.baselinePaymentAfterRefix,
                6,
            );
            for (const point of result.series) {
                expect(point.plan).toBeCloseTo(point.baseline, 6);
            }
        });

        it("matches a plain amortisation of the loan", () => {
            const facts = makeFacts();
            const result = simulatePlan(facts, nothingSettings(), TODAY);

            expect(result.baselineTotalInterest).toBeCloseTo(
                amortise(loanInput(facts, 4)).totalInterest,
                6,
            );
        });
    });

    it("reproduces amortise() for a lump sum at the refix and overpayments after", () => {
        const facts = makeFacts();
        const result = simulatePlan(
            facts,
            nothingSettings({
                reserve: 20_000,
                monthlyOverpaymentAfterFix: 250,
            }),
            TODAY,
        );
        const direct = amortise({
            ...loanInput(facts, 4),
            overpaymentSchedule: [
                { fromMonth: 1, monthlyAmount: 0 },
                { fromMonth: 49, monthlyAmount: 250 },
            ],
            lumpSums: { 49: 20_000 },
        });

        expect(result.totalInterest).toBeCloseTo(direct.totalInterest, 6);
        expect(result.payoffMonth).toBe(direct.payoffMonth);
        expect(result.interestSaved).toBeGreaterThan(0);
        expect(result.monthsSaved).toBe(360 - direct.payoffMonth);
    });

    describe("savings and the lump sum", () => {
        it("adds the fix's savings to the reserve by default", () => {
            const result = simulatePlan(
                makeFacts(),
                nothingSettings({ reserve: 10_000, monthlySaving: 500 }),
                TODAY,
            );

            expect(result.savingMonths).toBe(48);
            expect(result.saved).toBe(24_000);
            expect(result.cashAtRefix).toBe(34_000);
            expect(result.lumpSum).toBe(34_000);
            expect(result.lumpSumApplied).toBe(34_000);
            expect(result.cashAfterLump).toBe(0);
            expect(result.balanceAtRefixAfter).toBeCloseTo(
                result.balanceAtRefixBefore - 34_000,
                6,
            );
        });

        it("holds back cash when the lump sum is overridden", () => {
            const result = simulatePlan(
                makeFacts(),
                nothingSettings({
                    reserve: 10_000,
                    monthlySaving: 500,
                    lumpSum: 20_000,
                }),
                TODAY,
            );

            expect(result.lumpSum).toBe(20_000);
            expect(result.cashAfterLump).toBe(14_000);
        });

        it("caps a lump sum larger than the balance and clears the loan", () => {
            const result = simulatePlan(
                makeFacts(),
                nothingSettings({ reserve: 500_000 }),
                TODAY,
            );

            expect(result.lumpSumApplied).toBeCloseTo(
                result.balanceAtRefixBefore,
                6,
            );
            expect(result.balanceAtRefixAfter).toBe(0);
            expect(result.ltvAtRefixAfter).toBe(0);
            expect(result.cashAfterLump).toBeCloseTo(
                500_000 - result.balanceAtRefixBefore,
                6,
            );
            expect(result.payoffMonth).toBe(49);
            expect(result.paymentAfterRefix).toBe(0);
        });

        it("clears the loan the same way whichever effect is chosen", () => {
            const term = simulatePlan(
                makeFacts(),
                nothingSettings({ reserve: 500_000 }),
                TODAY,
            );
            const payment = simulatePlan(
                makeFacts(),
                nothingSettings({
                    reserve: 500_000,
                    lumpSumEffect: "reducePayment",
                }),
                TODAY,
            );

            expect(payment.totalInterest).toBeCloseTo(term.totalInterest, 6);
            expect(payment.payoffMonth).toBe(term.payoffMonth);
        });
    });

    describe("overpaying during the fix", () => {
        it("lets nothing in under a nil allowance, and keeps the money for the lump sum", () => {
            const facts = makeFacts();
            const result = simulatePlan(
                facts,
                nothingSettings({ monthlyOverpaymentDuringFix: 300 }),
                TODAY,
            );
            const baseline = simulatePlan(facts, nothingSettings(), TODAY);

            expect(result.overpaymentRequestedDuringFix).toBe(14_400);
            expect(result.overpaymentAppliedDuringFix).toBe(0);
            expect(result.balanceAtRefixBefore).toBeCloseTo(
                baseline.balanceAtRefixBefore,
                6,
            );
            expect(result.cashAtRefix).toBe(14_400);
            expect(result.lumpSumApplied).toBe(14_400);
        });

        it("applies what the allowance lets in and carries the rest to the lump sum", () => {
            const result = simulatePlan(
                makeFacts({ allowance: { type: "flat", amount: 1_200 } }),
                nothingSettings({ monthlyOverpaymentDuringFix: 200 }),
                TODAY,
            );

            // €1,200 a year for four years, of €2,400 a year asked for.
            expect(result.overpaymentAppliedDuringFix).toBeCloseTo(4_800, 6);
            expect(result.cashAtRefix).toBeCloseTo(9_600 - 4_800, 6);
        });

        it("applies all of it under an unlimited allowance", () => {
            const facts = makeFacts({ allowance: { type: "unlimited" } });
            const result = simulatePlan(
                facts,
                nothingSettings({ monthlyOverpaymentDuringFix: 200 }),
                TODAY,
            );
            const baseline = simulatePlan(facts, nothingSettings(), TODAY);

            expect(result.overpaymentAppliedDuringFix).toBeCloseTo(9_600, 6);
            expect(result.cashAtRefix).toBeCloseTo(0, 6);
            expect(result.balanceAtRefixBefore).toBeLessThan(
                baseline.balanceAtRefixBefore - 9_600,
            );
        });

        it("beats saving the same money for a lump sum, when it is let in", () => {
            const facts = makeFacts({ allowance: { type: "unlimited" } });
            const overpay = simulatePlan(
                facts,
                nothingSettings({ monthlyOverpaymentDuringFix: 200 }),
                TODAY,
            );
            const save = simulatePlan(
                facts,
                nothingSettings({ monthlySaving: 200 }),
                TODAY,
            );

            expect(overpay.totalInterest).toBeLessThan(save.totalInterest);
        });
    });

    describe("lump sum effect", () => {
        const settings = nothingSettings({ reserve: 40_000 });

        it("lowers the payment and keeps the end date under reducePayment", () => {
            const result = simulatePlan(
                makeFacts(),
                { ...settings, lumpSumEffect: "reducePayment" },
                TODAY,
            );

            expect(result.payoffMonth).toBe(360);
            expect(result.paymentAfterRefix).toBeLessThan(
                result.baselinePaymentAfterRefix - 100,
            );
            expect(result.interestSaved).toBeGreaterThan(0);
        });

        it("keeps the payment and ends sooner under reduceTerm, saving more", () => {
            const term = simulatePlan(makeFacts(), settings, TODAY);
            const payment = simulatePlan(
                makeFacts(),
                { ...settings, lumpSumEffect: "reducePayment" },
                TODAY,
            );

            expect(term.paymentAfterRefix).toBeCloseTo(
                term.baselinePaymentAfterRefix,
                6,
            );
            expect(term.payoffMonth).toBeLessThan(360);
            expect(term.interestSaved).toBeGreaterThan(payment.interestSaved);
        });

        it("still shortens the term with overpayments after a lower payment", () => {
            const result = simulatePlan(
                makeFacts(),
                {
                    ...settings,
                    lumpSumEffect: "reducePayment",
                    monthlyOverpaymentAfterFix: 300,
                },
                TODAY,
            );

            expect(result.payoffMonth).toBeLessThan(360);
            expect(result.totalOverpaid).toBeGreaterThan(40_000);
        });
    });

    describe("dates and today", () => {
        it("runs the whole fix with no drawdown date, and gives no dates", () => {
            const result = simulatePlan(makeFacts(), nothingSettings(), TODAY);

            expect(result.startMonth).toBe(0);
            expect(result.savingMonths).toBe(48);
            expect(result.refixDate).toBeUndefined();
            expect(result.payoffDate).toBeUndefined();
        });

        it("runs the whole fix when drawdown is still ahead", () => {
            const result = simulatePlan(
                makeFacts({ drawdown: { year: 2027, month: 3 } }),
                nothingSettings(),
                TODAY,
            );

            expect(result.startMonth).toBe(0);
            expect(result.savingMonths).toBe(48);
            expect(result.refixDate).toEqual({ year: 2031, month: 3 });
            expect(result.baselinePayoffDate).toEqual({
                year: 2057,
                month: 3,
            });
        });

        it("saves only for the months of the fix still to run", () => {
            const result = simulatePlan(
                makeFacts({ drawdown: { year: 2025, month: 12 } }),
                nothingSettings({ monthlySaving: 100 }),
                TODAY,
            );

            expect(result.startMonth).toBe(12);
            expect(result.savingMonths).toBe(36);
            expect(result.saved).toBe(3_600);
            expect(result.refixMonth).toBe(48);
        });

        it("pays the lump sum now once the fix has ended", () => {
            const result = simulatePlan(
                makeFacts({ drawdown: { year: 2020, month: 12 } }),
                nothingSettings({ reserve: 10_000, monthlySaving: 100 }),
                TODAY,
            );

            expect(result.startMonth).toBe(72);
            expect(result.refixMonth).toBe(72);
            expect(result.savingMonths).toBe(0);
            expect(result.saved).toBe(0);
            expect(result.lumpSum).toBe(10_000);
            expect(result.interestSaved).toBeGreaterThan(0);
        });

        it("pays the lump sum in month one with no fix", () => {
            const facts = makeFacts({ fixedMonths: 0, allowance: undefined });
            const result = simulatePlan(
                facts,
                nothingSettings({ reserve: 10_000 }),
                TODAY,
            );

            expect(result.refixMonth).toBe(0);
            expect(result.balanceAtRefixBefore).toBe(200_000);
            expect(result.balanceAtRefixAfter).toBe(190_000);
            expect(result.ltvAtRefixAfter).toBeCloseTo(76, 6);
        });
    });

    describe("the rate after the fix", () => {
        it("applies the target rate when the plan reaches the target", () => {
            const result = simulatePlan(
                makeFacts(),
                nothingSettings({
                    reserve: 30_000,
                    targetLtvPercent: 70,
                    rateAtTarget: 3,
                }),
                TODAY,
            );

            expect(result.ltvTarget?.status).toBe("reached");
            expect(result.rateAfterFix).toBe(3);
            expect(result.paymentAfterRefix).toBeLessThan(
                result.baselinePaymentAfterRefix,
            );
        });

        it("keeps the follow-on rate when the target is missed", () => {
            const result = simulatePlan(
                makeFacts(),
                nothingSettings({
                    reserve: 1_000,
                    targetLtvPercent: 70,
                    rateAtTarget: 3,
                }),
                TODAY,
            );

            expect(result.ltvTarget?.status).toBe("short");
            expect(result.rateAfterFix).toBe(4);
        });

        it("gives the baseline the target rate only if it gets there unaided", () => {
            const facts = makeFacts();
            const unaided = simulatePlan(
                facts,
                nothingSettings({ targetLtvPercent: 90, rateAtTarget: 3 }),
                TODAY,
            );
            const plain = simulatePlan(facts, nothingSettings(), TODAY);

            expect(unaided.ltvTarget?.status).toBe("met-before-lump");
            expect(unaided.baselineTotalInterest).toBeLessThan(
                plain.baselineTotalInterest,
            );
            expect(unaided.interestSaved).toBeCloseTo(0, 6);
        });
    });

    it("measures LTV at the refix against the house value", () => {
        const result = simulatePlan(
            makeFacts(),
            nothingSettings({ houseValue: { mode: "value", value: 200_000 } }),
            TODAY,
        );

        expect(result.houseValueAtRefix).toBe(200_000);
        expect(result.ltvAtRefixBefore).toBeCloseTo(
            (result.balanceAtRefixBefore / 200_000) * 100,
            6,
        );
    });

    it("gives a yearly series from drawdown to the end of the term", () => {
        const result = simulatePlan(
            makeFacts(),
            nothingSettings({ reserve: 20_000 }),
            TODAY,
        );

        expect(result.series).toHaveLength(31);
        expect(result.series[0]).toMatchObject({
            month: 0,
            year: 0,
            baseline: 200_000,
            plan: 200_000,
        });
        expect(result.series.at(-1)?.month).toBe(360);
        expect(result.series.at(-1)?.baseline).toBeCloseTo(0, 4);
        expect(result.series.at(-1)?.plan).toBe(0);
        expect(result.series[5].plan).toBeLessThan(result.series[5].baseline);
    });
});

describe("houseValueAt", () => {
    it("returns a given value as it is", () => {
        expect(
            houseValueAt(makeFacts(), { mode: "value", value: 260_000 }, 48),
        ).toBe(260_000);
    });

    it("compounds annual growth from the purchase price", () => {
        expect(
            houseValueAt(makeFacts(), { mode: "growth", annualPercent: 3 }, 48),
        ).toBeCloseTo(250_000 * 1.03 ** 4, 6);
        expect(
            houseValueAt(
                makeFacts(),
                { mode: "growth", annualPercent: -2 },
                24,
            ),
        ).toBeCloseTo(250_000 * 0.98 ** 2, 6);
    });
});

describe("assessLtvTarget", () => {
    const plan = {
        balanceAtRefixBefore: 190_000,
        lumpSumApplied: 0,
        houseValueAtRefix: 250_000,
        savingMonths: 40,
    };

    it("has nothing to say without a target", () => {
        expect(assessLtvTarget(plan, null)).toBeUndefined();
    });

    it("reports a target already met before any lump sum", () => {
        expect(assessLtvTarget(plan, 80)).toMatchObject({
            status: "met-before-lump",
            requiredLumpSum: 0,
            shortfall: 0,
            extraMonthlySaving: 0,
        });
    });

    it("reports a target the lump sum reaches", () => {
        expect(
            assessLtvTarget({ ...plan, lumpSumApplied: 20_000 }, 70),
        ).toMatchObject({
            status: "reached",
            targetBalance: 175_000,
            requiredLumpSum: 15_000,
            shortfall: 0,
        });
    });

    it("reports the shortfall and the monthly saving that closes it", () => {
        expect(
            assessLtvTarget({ ...plan, lumpSumApplied: 7_000 }, 70),
        ).toMatchObject({
            status: "short",
            requiredLumpSum: 15_000,
            shortfall: 8_000,
            monthsToSave: 40,
            extraMonthlySaving: 200,
        });
    });

    it("cannot save toward a shortfall with no fix left", () => {
        const result = assessLtvTarget(
            { ...plan, savingMonths: 0, lumpSumApplied: 7_000 },
            70,
        );
        expect(result?.status).toBe("short");
        expect(result?.extraMonthlySaving).toBeUndefined();
    });

    it("closes the gap when the extra saving is added to the plan", () => {
        const facts = makeFacts();
        const settings = nothingSettings({
            reserve: 1_000,
            monthlySaving: 50,
            targetLtvPercent: 70,
        });
        const short = simulatePlan(facts, settings, TODAY);
        const extra = short.ltvTarget?.extraMonthlySaving ?? 0;
        const closed = simulatePlan(
            facts,
            { ...settings, monthlySaving: 50 + extra + 0.01 },
            TODAY,
        );

        expect(short.ltvTarget?.status).toBe("short");
        expect(extra).toBeGreaterThan(0);
        expect(closed.ltvTarget?.status).toBe("reached");
        expect(closed.ltvAtRefixAfter).toBeCloseTo(70, 2);
    });
});
