import { describe, expect, it } from "vitest";
import {
    compareLumpSumEffects,
    compareRefixRates,
    ltvByHouseGrowth,
    ltvTargetProgress,
    ltvTargetWorth,
    refixTiming,
} from "../refix";
import { simulatePlan } from "../simulate";
import { makeFacts, nothingSettings, TODAY } from "./fixtures";

const dated = makeFacts({ drawdown: { year: 2026, month: 10 } });

describe("refixTiming", () => {
    it("counts the months to the refix from today", () => {
        expect(refixTiming(dated, TODAY)).toEqual({
            status: "ahead",
            month: 48,
            date: { year: 2030, month: 10 },
            monthsToGo: 46,
        });
    });

    it("says when the fix has ended", () => {
        const timing = refixTiming(
            makeFacts({ drawdown: { year: 2019, month: 1 } }),
            TODAY,
        );
        expect(timing).toMatchObject({ status: "ended", monthsToGo: 0 });
    });

    it("degrades to the mortgage month without a drawdown date", () => {
        expect(refixTiming(makeFacts(), TODAY)).toEqual({
            status: "undated",
            month: 48,
            date: undefined,
            monthsToGo: 0,
        });
    });

    it("has no refix without a fix", () => {
        expect(refixTiming(makeFacts({ fixedMonths: 0 }), TODAY)).toEqual({
            status: "no-fix",
        });
    });
});

describe("ltvTargetProgress", () => {
    it.each([
        [90, 90, 80, 0],
        [90, 85, 80, 0.5],
        [90, 80, 80, 1],
        [90, 75, 80, 1],
        [90, 92, 80, 0],
        [78, 78, 80, 1],
    ])("from %d%% at %d%% toward %d%% is %d", (start, now, target, expected) => {
        expect(ltvTargetProgress(start, now, target)).toBeCloseTo(expected, 9);
    });
});

describe("ltvByHouseGrowth", () => {
    const facts = makeFacts();
    const settings = nothingSettings({ reserve: 10_000, targetLtvPercent: 70 });
    const plan = simulatePlan(facts, settings, TODAY);

    it("matches the plan at the growth the plan assumes", () => {
        const [flat] = ltvByHouseGrowth(facts, plan, 70, [0]);

        expect(flat.houseValue).toBe(250_000);
        expect(flat.ltvBefore).toBeCloseTo(plan.ltvAtRefixBefore, 9);
        expect(flat.ltvAfter).toBeCloseTo(plan.ltvAtRefixAfter, 9);
        expect(flat.target).toEqual(plan.ltvTarget);
    });

    it("lowers the LTV and the lump sum needed as prices grow", () => {
        const rows = ltvByHouseGrowth(facts, plan, 70);

        expect(rows.map((row) => row.annualPercent)).toEqual([0, 1, 2, 3, 4]);
        expect(rows[1].houseValue).toBeCloseTo(250_000 * 1.01 ** 4, 6);
        for (let i = 1; i < rows.length; i++) {
            expect(rows[i].ltvAfter).toBeLessThan(rows[i - 1].ltvAfter);
            expect(rows[i].target?.requiredLumpSum ?? 0).toBeLessThanOrEqual(
                rows[i - 1].target?.requiredLumpSum ?? 0,
            );
        }
    });

    it("leaves the target out when there is none", () => {
        const [row] = ltvByHouseGrowth(facts, plan, null, [2]);
        expect(row.target).toBeUndefined();
    });
});

describe("compareRefixRates", () => {
    const facts = makeFacts();
    const settings = nothingSettings({
        reserve: 10_000,
        monthlyOverpaymentAfterFix: 200,
    });

    it("includes the assumed rate, sorted and without duplicates", () => {
        const rows = compareRefixRates(facts, settings, TODAY, [4.5, 3.5, 4]);

        expect(rows.map((row) => row.rate)).toEqual([3.5, 4, 4.5]);
        expect(rows.filter((row) => row.isAssumed).map((r) => r.rate)).toEqual([
            4,
        ]);
    });

    it("prices each rate against the assumed one", () => {
        const rows = compareRefixRates(facts, settings, TODAY, [3.5, 4.5]);
        const assumed = simulatePlan(facts, settings, TODAY);
        const [low, mid, high] = rows;

        expect(mid.paymentDifference).toBe(0);
        expect(mid.interestDifference).toBe(0);
        expect(mid.totalInterest).toBeCloseTo(assumed.totalInterest, 6);
        expect(low.paymentDifference).toBeLessThan(0);
        expect(high.interestDifference).toBeGreaterThan(0);
        expect(high.paymentDifference).toBeGreaterThan(0);
    });

    it("takes each rate as the rate got, even with a target rate set", () => {
        const withTarget = {
            ...settings,
            targetLtvPercent: 80,
            rateAtTarget: 3,
        };
        const rows = compareRefixRates(facts, withTarget, TODAY, [3.5]);
        const at35 = simulatePlan(
            facts,
            { ...settings, rateAfterFix: 3.5 },
            TODAY,
        );

        expect(rows[0].totalInterest).toBeCloseTo(at35.totalInterest, 6);
    });
});

describe("compareLumpSumEffects", () => {
    it("trades a lower payment for more interest", () => {
        const facts = makeFacts();
        const settings = nothingSettings({ reserve: 30_000 });
        const both = compareLumpSumEffects(facts, settings, TODAY);
        const plan = simulatePlan(facts, settings, TODAY);

        expect(both.reduceTerm.totalInterest).toBeCloseTo(
            plan.totalInterest,
            6,
        );
        expect(both.reducePayment.paymentAfterRefix).toBeLessThan(
            both.reduceTerm.paymentAfterRefix,
        );
        expect(both.reducePayment.payoffMonth).toBe(360);
        expect(both.reduceTerm.payoffMonth).toBeLessThan(360);
        expect(both.reduceTerm.interestSaved).toBeGreaterThan(
            both.reducePayment.interestSaved,
        );
    });
});

describe("ltvTargetWorth", () => {
    const facts = makeFacts();

    it("claims nothing when no target rate is entered", () => {
        expect(
            ltvTargetWorth(
                facts,
                nothingSettings({ targetLtvPercent: 70 }),
                TODAY,
            ),
        ).toEqual({ status: "no-rate" });
    });

    it("has nothing to say without a target", () => {
        expect(
            ltvTargetWorth(facts, nothingSettings({ rateAtTarget: 3 }), TODAY),
        ).toEqual({ status: "no-target" });
    });

    it("prices the rate alone, on a lump sum that reaches the target", () => {
        const settings = nothingSettings({
            reserve: 5_000,
            targetLtvPercent: 70,
            rateAtTarget: 3.5,
        });
        const worth = ltvTargetWorth(facts, settings, TODAY);
        const plan = simulatePlan(facts, settings, TODAY);
        if (worth.status !== "worth") throw new Error(worth.status);

        expect(worth.planReaches).toBe(false);
        expect(worth.lumpSum).toBe(
            Math.ceil(plan.ltvTarget?.requiredLumpSum ?? 0),
        );
        expect(worth.rateIfReached).toBe(3.5);
        expect(worth.rateOtherwise).toBe(4);
        expect(worth.paymentSaving).toBeGreaterThan(0);
        expect(worth.interestSaving).toBeGreaterThan(0);

        const otherwise = simulatePlan(
            facts,
            { ...settings, lumpSum: worth.lumpSum, rateAtTarget: null },
            TODAY,
        );
        expect(worth.interestOtherwise).toBeCloseTo(otherwise.totalInterest, 6);
    });

    it("uses the plan's own lump sum when it already reaches the target", () => {
        const settings = nothingSettings({
            reserve: 40_000,
            targetLtvPercent: 70,
            rateAtTarget: 3.5,
        });
        const worth = ltvTargetWorth(facts, settings, TODAY);
        if (worth.status !== "worth") throw new Error(worth.status);

        expect(worth.planReaches).toBe(true);
        expect(worth.lumpSum).toBe(40_000);
        expect(worth.interestIfReached).toBeCloseTo(
            simulatePlan(facts, settings, TODAY).totalInterest,
            6,
        );
    });
});
