import { describe, expect, it } from "vitest";
import {
    assessIncomeScenarios,
    type HouseholdMember,
    splitHouseholdCosts,
} from "@/lib/mortgage/household-split";

const members: HouseholdMember[] = [
    {
        id: "a",
        label: "Earner A",
        netMonthlyIncome: 4000,
        otherCommitments: 200,
    },
    {
        id: "b",
        label: "Earner B",
        netMonthlyIncome: 2000,
        fixedContribution: 500,
    },
];

describe("splitHouseholdCosts", () => {
    it("honours a fixed contribution and gives the rest to the other member", () => {
        const split = splitHouseholdCosts(1500, members);
        const [a, b] = split.members;

        expect(b.contribution).toBe(500);
        expect(a.contribution).toBe(1000);
        expect(a.contribution + b.contribution).toBe(1500);
    });

    it("reports each member's share of household income", () => {
        const [a, b] = splitHouseholdCosts(1500, members).members;

        expect(a.incomeSharePercent).toBeCloseTo(66.67, 2);
        expect(b.incomeSharePercent).toBeCloseTo(33.33, 2);
    });

    it("shows how far the arrangement sits from proportional", () => {
        const [a, b] = splitHouseholdCosts(1500, members).members;

        // Proportional would be 1000 / 500: this arrangement is exactly that.
        expect(a.overProportional).toBeCloseTo(0, 6);
        expect(b.overProportional).toBeCloseTo(0, 6);
    });

    it("flags a member paying over their proportional share", () => {
        const [a, b] = splitHouseholdCosts(1200, members).members;

        // Proportional is 800 / 400, but B's contribution is fixed at 500.
        expect(b.overProportional).toBeCloseTo(100, 6);
        expect(a.overProportional).toBeCloseTo(-100, 6);
    });

    it("takes personal commitments off what is left", () => {
        const [a] = splitHouseholdCosts(1500, members).members;

        expect(a.leftOver).toBe(4000 - 1000 - 200);
    });

    it("splits by income when nobody has a fixed contribution", () => {
        const split = splitHouseholdCosts(1500, [
            { id: "a", label: "A", netMonthlyIncome: 4000 },
            { id: "b", label: "B", netMonthlyIncome: 2000 },
        ]);

        expect(split.members[0].contribution).toBeCloseTo(1000, 6);
        expect(split.members[1].contribution).toBeCloseTo(500, 6);
    });

    it("caps a fixed contribution at the total cost", () => {
        const split = splitHouseholdCosts(300, members);

        expect(split.members[1].contribution).toBe(300);
        expect(split.members[0].contribution).toBe(0);
    });

    it("marks the split unaffordable when someone cannot cover their part", () => {
        const split = splitHouseholdCosts(1500, [
            { id: "a", label: "A", netMonthlyIncome: 4000 },
            {
                id: "b",
                label: "B",
                netMonthlyIncome: 300,
                fixedContribution: 500,
            },
        ]);

        expect(split.affordable).toBe(false);
        expect(split.members[1].leftOver).toBe(-200);
    });

    it("handles a member with no income", () => {
        const split = splitHouseholdCosts(1500, [
            { id: "a", label: "A", netMonthlyIncome: 4000 },
            { id: "b", label: "B", netMonthlyIncome: 0 },
        ]);

        expect(split.members[0].contribution).toBe(1500);
        expect(split.members[1].contribution).toBe(0);
        expect(split.members[1].costToIncomePercent).toBe(0);
    });

    it("splits evenly when nobody has any income", () => {
        const split = splitHouseholdCosts(1000, [
            { id: "a", label: "A", netMonthlyIncome: 0 },
            { id: "b", label: "B", netMonthlyIncome: 0 },
        ]);

        expect(split.members.map((m) => m.contribution)).toEqual([500, 500]);
        expect(split.affordable).toBe(false);
    });
});

describe("assessIncomeScenarios", () => {
    it("keeps the agreed contribution when an income falls", () => {
        const [outcome] = assessIncomeScenarios(1500, members, [
            { label: "B stops earning", incomes: { b: 0 } },
        ]);

        expect(outcome.asAgreed.members[1].contribution).toBe(500);
        expect(outcome.asAgreed.affordable).toBe(false);
    });

    it("moves the whole cost onto the earner under a proportional split", () => {
        const [outcome] = assessIncomeScenarios(1500, members, [
            { label: "B stops earning", incomes: { b: 0 } },
        ]);

        expect(outcome.proportional.members[0].contribution).toBe(1500);
        expect(outcome.proportional.members[1].contribution).toBe(0);
    });

    it("leaves members not named in the scenario unchanged", () => {
        const [outcome] = assessIncomeScenarios(1500, members, [
            { label: "B gets a raise", incomes: { b: 3000 } },
        ]);

        expect(outcome.asAgreed.members[0].netMonthlyIncome).toBe(4000);
        expect(outcome.asAgreed.members[1].netMonthlyIncome).toBe(3000);
    });

    it("rebalances the proportional split when an income rises", () => {
        const [outcome] = assessIncomeScenarios(1500, members, [
            { label: "B gets a raise", incomes: { b: 4000 } },
        ]);

        expect(outcome.proportional.members[0].contribution).toBeCloseTo(
            750,
            6,
        );
        expect(outcome.proportional.members[1].contribution).toBeCloseTo(
            750,
            6,
        );
    });
});
