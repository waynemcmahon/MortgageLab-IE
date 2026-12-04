import { describe, expect, it } from "vitest";
import {
    compareOverpaymentVsInvesting,
    compareOverpaymentVsPension,
} from "@/lib/mortgage/payoff-options";
import { simulatePlan } from "../simulate";
import {
    compareSpareMoney,
    oneOffIncomeEffects,
    reserveHoldingCost,
} from "../spare-money";
import { makeFacts, nothingSettings, TODAY } from "./fixtures";

const facts = makeFacts();
const settings = nothingSettings({
    reserve: 10_000,
    monthlySaving: 300,
    monthlyOverpaymentAfterFix: 200,
});

describe("compareSpareMoney", () => {
    const payoff = {
        pension: {
            marginalReliefPercent: 40,
            expectedReturnPercent: 5,
            years: 20,
        },
        investing: {
            monthlyAmount: 100,
            years: 20,
            returnsPercent: [3, 6],
            exitTaxPercent: 38,
            deemedDisposalYears: 8,
        },
    };

    it("overpays the amount after the fix, on top of the plan", () => {
        const result = compareSpareMoney({
            facts,
            settings,
            today: TODAY,
            payoff: {},
            monthlyAmount: 150,
            years: 15,
        });
        const more = simulatePlan(
            facts,
            { ...settings, monthlyOverpaymentAfterFix: 350 },
            TODAY,
        );
        const plan = simulatePlan(facts, settings, TODAY);

        expect(result.mortgageRate).toBe(4);
        expect(result.mortgage.payoffMonth).toBe(more.payoffMonth);
        expect(result.mortgage.interestSaved).toBeCloseTo(
            plan.totalInterest - more.totalInterest,
            6,
        );
        expect(result.pension).toBeUndefined();
        expect(result.investing).toBeUndefined();
    });

    it("compares a pension and a fund at the rate after the fix, over the horizon", () => {
        const result = compareSpareMoney({
            facts,
            settings,
            today: TODAY,
            payoff,
            monthlyAmount: 150,
            years: 15,
        });

        expect(result.mortgage.value).toBeCloseTo(
            result.pension?.mortgageValue ?? 0,
            6,
        );
        expect(result.mortgage.value).toBeCloseTo(
            result.investing?.mortgageValue ?? 0,
            6,
        );
        expect(result.pension).toEqual(
            compareOverpaymentVsPension({
                monthlyAmount: 150,
                mortgageRate: 4,
                marginalReliefPercent: 40,
                expectedPensionReturnPercent: 5,
                years: 15,
            }),
        );
        expect(result.investing).toEqual(
            compareOverpaymentVsInvesting({
                monthlyAmount: 150,
                mortgageRate: 4,
                years: 15,
                returnsPercent: [3, 6],
                tax: {
                    type: "exitTax",
                    ratePercent: 38,
                    deemedDisposalYears: 8,
                },
            }),
        );
    });

    it("uses the target rate when the plan wins it", () => {
        const result = compareSpareMoney({
            facts,
            settings: {
                ...settings,
                reserve: 60_000,
                targetLtvPercent: 70,
                rateAtTarget: 3.5,
            },
            today: TODAY,
            payoff,
            monthlyAmount: 100,
            years: 20,
        });
        expect(result.mortgageRate).toBe(3.5);
    });
});

describe("reserveHoldingCost", () => {
    it("prices holding the reserve for the rest of the fix at the fixed rate", () => {
        const result = reserveHoldingCost({
            facts,
            settings,
            today: TODAY,
            depositRatePercent: 2,
            dirtPercent: 33,
        });

        expect(result).toBeDefined();
        expect(result?.months).toBe(48);
        expect(result?.mortgageRate).toBe(3.5);
        expect(result?.canGoInDuringFix).toBe(false);
        expect(result?.cost.netCost).toBeGreaterThan(0);
        expect(result?.breakevenRate).toBeCloseTo(3.5 / 0.67, 9);
    });

    it("knows when the allowance lets the cash in", () => {
        const result = reserveHoldingCost({
            facts: makeFacts({ allowance: { type: "flat", amount: 5_000 } }),
            settings,
            today: TODAY,
            depositRatePercent: 2,
            dirtPercent: 33,
        });
        expect(result?.canGoInDuringFix).toBe(true);
    });

    it("is undefined with no reserve or no fix left", () => {
        expect(
            reserveHoldingCost({
                facts,
                settings: { ...settings, reserve: 0 },
                today: TODAY,
                depositRatePercent: 2,
                dirtPercent: 33,
            }),
        ).toBeUndefined();
        expect(
            reserveHoldingCost({
                facts: makeFacts({ drawdown: { year: 2019, month: 1 } }),
                settings,
                today: TODAY,
                depositRatePercent: 2,
                dirtPercent: 33,
            }),
        ).toBeUndefined();
    });
});

describe("oneOffIncomeEffects", () => {
    const income = {
        label: "a bonus",
        grossAmounts: [2_000, 5_000],
        marginalTaxPercent: 50,
        atMonth: 18,
    };

    it("adds the income after tax to the lump sum", () => {
        const { joinsLumpSum, effects } = oneOffIncomeEffects({
            facts,
            settings,
            today: TODAY,
            income,
        });
        const plan = simulatePlan(facts, settings, TODAY);
        const with2500 = simulatePlan(
            facts,
            { ...settings, reserve: 12_500 },
            TODAY,
        );

        expect(joinsLumpSum).toBe(true);
        expect(effects.map((e) => e.net)).toEqual([1_000, 2_500]);
        expect(effects[1].interestSaved).toBeCloseTo(
            plan.totalInterest - with2500.totalInterest,
            6,
        );
        expect(effects[1].interestSaved ?? 0).toBeGreaterThan(
            effects[0].interestSaved ?? 0,
        );
    });

    it("adds it to a set lump sum too", () => {
        const { effects } = oneOffIncomeEffects({
            facts,
            settings: { ...settings, lumpSum: 5_000 },
            today: TODAY,
            income,
        });
        const with2500 = simulatePlan(
            facts,
            { ...settings, reserve: 12_500, lumpSum: 7_500 },
            TODAY,
        );
        const plan = simulatePlan(
            facts,
            { ...settings, lumpSum: 5_000 },
            TODAY,
        );

        expect(effects[1].interestSaved).toBeCloseTo(
            plan.totalInterest - with2500.totalInterest,
            6,
        );
    });

    it("gives only the amount after tax for income arriving after the refix", () => {
        const { joinsLumpSum, effects } = oneOffIncomeEffects({
            facts,
            settings,
            today: TODAY,
            income: { ...income, atMonth: 60 },
        });

        expect(joinsLumpSum).toBe(false);
        expect(effects[0]).toEqual({ gross: 2_000, net: 1_000 });
    });
});
