import { describe, expect, it } from "vitest";
import { planSensitivity } from "../sensitivity";
import { simulatePlan } from "../simulate";
import { makeFacts, nothingSettings, TODAY } from "./fixtures";

const settings = nothingSettings({
    reserve: 10_000,
    monthlySaving: 400,
    monthlyOverpaymentAfterFix: 200,
});

describe("planSensitivity", () => {
    it("under a nil allowance offers saving more and overpaying after, not overpaying during", () => {
        const { levers, base } = planSensitivity(makeFacts(), settings, TODAY);

        expect(levers.map((lever) => lever.id)).toEqual([
            "save-during-fix",
            "overpay-after-fix",
        ]);
        expect(base).toEqual(simulatePlan(makeFacts(), settings, TODAY));
    });

    it("offers overpaying during the fix when the allowance lets money in", () => {
        const { levers } = planSensitivity(
            makeFacts({ allowance: { type: "unlimited" } }),
            settings,
            TODAY,
        );

        expect(levers.map((lever) => lever.id)).toEqual([
            "save-during-fix",
            "overpay-during-fix",
            "overpay-after-fix",
        ]);
        const during = levers.find((l) => l.id === "overpay-during-fix");
        const saving = levers.find((l) => l.id === "save-during-fix");
        // The same money in earlier cancels more interest than held as cash.
        expect(during?.interestSaved).toBeGreaterThan(
            saving?.interestSaved ?? Number.POSITIVE_INFINITY,
        );
    });

    it("measures saving more as the extra lump sum it makes", () => {
        const facts = makeFacts();
        const { levers } = planSensitivity(facts, settings, TODAY, 100);
        const saving = levers.find((l) => l.id === "save-during-fix");
        const direct = simulatePlan(
            facts,
            { ...settings, monthlySaving: 500 },
            TODAY,
        );
        const base = simulatePlan(facts, settings, TODAY);

        expect(saving?.extraPaidIn).toBe(100 * 48);
        expect(saving?.interestSaved).toBeCloseTo(
            base.totalInterest - direct.totalInterest,
            6,
        );
        expect(saving?.interestSavedPerEuro).toBeCloseTo(
            (saving?.interestSaved ?? 0) / 4800,
            9,
        );
        expect(saving?.monthsSaved).toBeGreaterThan(0);
    });

    it("pays extra savings in even when the lump sum is a set amount", () => {
        const facts = makeFacts();
        const fixed = { ...settings, lumpSum: 15_000 };
        const { levers } = planSensitivity(facts, fixed, TODAY, 100);
        const saving = levers.find((l) => l.id === "save-during-fix");

        expect(saving?.interestSaved).toBeGreaterThan(0);
        const direct = simulatePlan(
            facts,
            { ...fixed, monthlySaving: 500, lumpSum: 15_000 + 4800 },
            TODAY,
        );
        expect(saving?.payoffMonth).toBe(direct.payoffMonth);
    });

    it("counts overpaying after the fix until the mortgage is paid off", () => {
        const { levers } = planSensitivity(makeFacts(), settings, TODAY, 100);
        const after = levers.find((l) => l.id === "overpay-after-fix");

        expect(after?.interestSaved).toBeGreaterThan(0);
        expect(after?.extraPaidIn).toBe(100 * ((after?.payoffMonth ?? 0) - 48));
    });

    it("flags a lever that carries the plan to the LTV target", () => {
        const facts = makeFacts();
        const probe = simulatePlan(
            facts,
            { ...settings, targetLtvPercent: 60 },
            TODAY,
        );
        const shortfall = probe.ltvTarget?.shortfall ?? 0;
        expect(shortfall).toBeGreaterThan(0);

        const step = Math.ceil(shortfall / 48) + 1;
        const { levers } = planSensitivity(
            facts,
            { ...settings, targetLtvPercent: 60 },
            TODAY,
            step,
        );

        expect(
            levers.find((l) => l.id === "save-during-fix")?.reachesTarget,
        ).toBe(true);
        expect(
            levers.find((l) => l.id === "overpay-after-fix")?.reachesTarget,
        ).toBe(false);
    });

    it("has nothing to save toward once the fix has ended", () => {
        const { levers } = planSensitivity(
            makeFacts({ drawdown: { year: 2019, month: 1 } }),
            settings,
            TODAY,
        );

        expect(levers.map((lever) => lever.id)).toEqual(["overpay-after-fix"]);
    });
});
