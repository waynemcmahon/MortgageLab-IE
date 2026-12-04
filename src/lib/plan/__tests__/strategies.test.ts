import { describe, expect, it } from "vitest";
import { simulatePlan } from "../simulate";
import { budgetFromSettings, compareStrategies } from "../strategies";
import { makeFacts, nothingSettings, TODAY } from "./fixtures";

const budget = { reserve: 20_000, monthlyDuringFix: 400, monthlyAfterFix: 300 };

describe("compareStrategies", () => {
    it("offers the core strategies under a nil allowance, with no target", () => {
        const { strategies } = compareStrategies(
            makeFacts(),
            nothingSettings(),
            budget,
            TODAY,
        );

        expect(strategies.map((s) => s.id)).toEqual([
            "nothing",
            "reserve-lump",
            "save-and-lump",
            "lump-then-overpay",
        ]);
    });

    it("makes doing nothing the baseline", () => {
        const { strategies } = compareStrategies(
            makeFacts(),
            nothingSettings(),
            budget,
            TODAY,
        );
        const nothing = strategies[0].result;

        expect(nothing.interestSaved).toBeCloseTo(0, 6);
        expect(nothing.lumpSum).toBe(0);
        expect(nothing.payoffMonth).toBe(360);
    });

    it("spends the budget as each strategy says", () => {
        const { strategies } = compareStrategies(
            makeFacts(),
            nothingSettings(),
            budget,
            TODAY,
        );
        const byId = Object.fromEntries(
            strategies.map((s) => [s.id, s.result]),
        );

        expect(byId["reserve-lump"].lumpSum).toBe(20_000);
        expect(byId["save-and-lump"].lumpSum).toBe(20_000 + 400 * 48);
        expect(byId["lump-then-overpay"].lumpSum).toBe(20_000 + 400 * 48);
        expect(byId["lump-then-overpay"].totalInterest).toBeLessThan(
            byId["save-and-lump"].totalInterest,
        );
    });

    it("adds overpaying during the fix when the allowance lets money in", () => {
        const { strategies, bestId } = compareStrategies(
            makeFacts({ allowance: { type: "unlimited" } }),
            nothingSettings(),
            budget,
            TODAY,
        );
        const overpay = strategies.find((s) => s.id === "overpay-during-fix");

        expect(overpay?.result.overpaymentAppliedDuringFix).toBeCloseTo(
            400 * 48,
            6,
        );
        expect(bestId).toBe("overpay-during-fix");
    });

    it("does not offer overpaying during a fix that has ended", () => {
        const { strategies } = compareStrategies(
            makeFacts({
                allowance: { type: "unlimited" },
                drawdown: { year: 2019, month: 1 },
            }),
            nothingSettings(),
            budget,
            TODAY,
        );

        expect(strategies.some((s) => s.id === "overpay-during-fix")).toBe(
            false,
        );
    });

    it("pays in just enough to reach the target, and keeps the rest", () => {
        const { strategies } = compareStrategies(
            makeFacts(),
            nothingSettings({ targetLtvPercent: 70 }),
            budget,
            TODAY,
        );
        const target = strategies.find((s) => s.id === "target-then-overpay");
        const all = strategies.find((s) => s.id === "lump-then-overpay");

        expect(target?.label).toBe("Reach 70% LTV, keep the rest");
        expect(target?.result.ltvAtRefixAfter).toBeCloseTo(70, 6);
        expect(target?.result.ltvTarget?.status).toBe("reached");
        expect(target?.result.cashAfterLump).toBeGreaterThan(0);
        expect(target?.result.lumpSum).toBeLessThan(all?.result.lumpSum ?? 0);
    });

    it("leaves out the target variant when reaching it takes everything", () => {
        const { strategies } = compareStrategies(
            makeFacts(),
            nothingSettings({ targetLtvPercent: 50 }),
            budget,
            TODAY,
        );

        expect(strategies.some((s) => s.id === "target-then-overpay")).toBe(
            false,
        );
    });

    it("marks the strategy with the least interest as best", () => {
        const { strategies, bestId } = compareStrategies(
            makeFacts(),
            nothingSettings(),
            budget,
            TODAY,
        );
        const least = Math.min(
            ...strategies.map((s) => s.result.totalInterest),
        );

        expect(
            strategies.find((s) => s.id === bestId)?.result.totalInterest,
        ).toBe(least);
    });

    it("inherits the rate assumptions from the base settings", () => {
        const base = nothingSettings({ rateAfterFix: 5 });
        const { strategies } = compareStrategies(
            makeFacts(),
            base,
            budget,
            TODAY,
        );

        expect(strategies[1].result.totalInterest).toBeCloseTo(
            simulatePlan(makeFacts(), { ...base, reserve: 20_000 }, TODAY)
                .totalInterest,
            6,
        );
    });
});

describe("budgetFromSettings", () => {
    it("adds saving and overpaying during the fix together", () => {
        expect(
            budgetFromSettings(
                nothingSettings({
                    reserve: 5_000,
                    monthlySaving: 200,
                    monthlyOverpaymentDuringFix: 100,
                    monthlyOverpaymentAfterFix: 400,
                }),
            ),
        ).toEqual({
            reserve: 5_000,
            monthlyDuringFix: 300,
            monthlyAfterFix: 400,
        });
    });
});
