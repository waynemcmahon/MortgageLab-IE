import { describe, expect, it } from "vitest";
import { PlanSettingsSchema } from "@/lib/schemas/plan";
import { type Scenario, ScenarioSchema } from "@/lib/schemas/scenario";
import example from "../../../../scenarios/example.json";
import { getMortgageFacts } from "../facts";
import { defaultPlanSettings, deployableReserve } from "../settings";

const scenario = (patch?: (raw: typeof example) => void): Scenario => {
    const raw = structuredClone(example);
    patch?.(raw);
    return ScenarioSchema.parse(raw);
};

const defaultsFor = (s: Scenario) => {
    const facts = getMortgageFacts(s);
    if (!facts) throw new Error("expected facts");
    return defaultPlanSettings(s, facts);
};

describe("defaultPlanSettings", () => {
    it("seeds the plan from the example scenario", () => {
        expect(defaultsFor(scenario())).toEqual({
            reserve: 15_000,
            monthlySaving: 800,
            monthlyOverpaymentDuringFix: 0,
            lumpSum: null,
            monthlyOverpaymentAfterFix: 300,
            rateAfterFix: 4.15,
            rateAtTarget: 3.4,
            lumpSumEffect: "reduceTerm",
            houseValue: { mode: "growth", annualPercent: 0 },
            targetLtvPercent: 80,
        });
    });

    it("always validates", () => {
        expect(
            PlanSettingsSchema.safeParse(defaultsFor(scenario())).success,
        ).toBe(true);
    });

    it("overpays during the fix only where the allowance lets it in", () => {
        const withPlan = (allowance: number) =>
            defaultsFor(
                scenario((raw) => {
                    raw.payoff.plans[0].monthlyDuringFix = 150;
                    raw.products[0].overpaymentAllowance = {
                        type: "flat",
                        amount: allowance,
                    };
                }),
            );

        expect(withPlan(5_000)).toMatchObject({
            monthlyOverpaymentDuringFix: 150,
            monthlySaving: 650,
        });
        expect(withPlan(0)).toMatchObject({
            monthlyOverpaymentDuringFix: 0,
            monthlySaving: 800,
        });
    });

    it("uses the saving capacity with no plans", () => {
        const settings = defaultsFor(
            scenario((raw) => {
                raw.payoff.plans = [];
            }),
        );
        expect(settings.monthlyOverpaymentAfterFix).toBe(800);
    });

    it("saves nothing during a fix there is not", () => {
        const settings = defaultsFor(
            scenario((raw) => {
                raw.products[0].available = false;
            }),
        );
        expect(settings.monthlySaving).toBe(0);
        expect(settings.rateAfterFix).toBe(4.15);
    });

    it("passes a null LTV target and a missing target rate through", () => {
        const settings = defaultsFor(
            scenario((raw) => {
                Object.assign(raw.borrowing, { switchingLtvPercent: null });
                Reflect.deleteProperty(raw.assumptions, "switchTargetRate");
            }),
        );
        expect(settings.targetLtvPercent).toBeNull();
        expect(settings.rateAtTarget).toBeNull();
    });
});

describe("deployableReserve", () => {
    it("derives the reserve from the cash position when it is not set", () => {
        const s = scenario((raw) => {
            Reflect.deleteProperty(raw.payoff.reserve, "amount");
        });
        const facts = getMortgageFacts(s);
        if (!facts) throw new Error("expected facts");

        // €55,000 less the €30,000 deposit, stamp duty of €3,000, closing
        // costs of €3,885 at the top of their range and a €4,000 emergency fund.
        expect(deployableReserve(s, facts)).toBe(14_115);
    });

    it("never goes below nothing", () => {
        const s = scenario((raw) => {
            Reflect.deleteProperty(raw.payoff.reserve, "amount");
            raw.cash.available = 30_000;
        });
        const facts = getMortgageFacts(s);
        if (!facts) throw new Error("expected facts");

        expect(deployableReserve(s, facts)).toBe(0);
    });
});
