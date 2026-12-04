import { describe, expect, it } from "vitest";
import { amortise, balanceAtMonth } from "@/lib/mortgage/overpayment-strategy";
import { type Scenario, ScenarioSchema } from "@/lib/schemas/scenario";
import example from "../../../../scenarios/example.json";
import {
    allowanceIsNil,
    dateForMonth,
    describeMonth,
    getMortgageFacts,
    getPositionToday,
    loanForPrice,
    loanInput,
    monthlyHouseCost,
    monthsElapsed,
    planStartMonth,
} from "../facts";
import { makeFacts } from "./fixtures";

const scenario = (patch?: (raw: typeof example) => void): Scenario => {
    const raw = structuredClone(example);
    patch?.(raw);
    return ScenarioSchema.parse(raw);
};

describe("getMortgageFacts", () => {
    it("derives the loan from the example scenario", () => {
        const facts = getMortgageFacts(scenario());

        expect(facts).toMatchObject({
            lender: "Example Bank",
            productName: "4 Year Fixed",
            principal: 270_000,
            termMonths: 360,
            rate: 3.6,
            fixedMonths: 48,
            followOnRate: 4.15,
            propertyPrice: 300_000,
            ltvAtDrawdownPercent: 90,
            drawdown: { year: 2026, month: 10 },
            switchingLtvPercent: 80,
            switchTargetRate: 3.4,
        });
    });

    it("gives the payment amortise() starts from", () => {
        const facts = getMortgageFacts(scenario());
        if (!facts) throw new Error("expected facts");

        expect(facts.scheduledPayment).toBeCloseTo(
            amortise(loanInput(facts)).initialPayment,
            8,
        );
    });

    it("takes the loan as offered over the LTV-derived one", () => {
        const facts = getMortgageFacts(
            scenario((raw) => {
                Object.assign(raw.borrowing, { loanAmount: 250_000 });
            }),
        );
        expect(facts?.principal).toBe(250_000);
    });

    it("skips unavailable products", () => {
        const facts = getMortgageFacts(
            scenario((raw) => {
                Object.assign(raw.products[0], { available: false });
            }),
        );
        expect(facts?.productName).toBe("Variable Rate");
        expect(facts?.fixedMonths).toBe(0);
    });

    it("treats a fix as long as the term as no refix", () => {
        const facts = getMortgageFacts(
            scenario((raw) => {
                raw.products[0].fixedTermYears = 30;
            }),
        );
        expect(facts?.fixedMonths).toBe(0);
    });

    it("has no drawdown without a date", () => {
        const facts = getMortgageFacts(
            scenario((raw) => {
                Reflect.deleteProperty(raw.borrowing, "drawdownDate");
            }),
        );
        expect(facts?.drawdown).toBeUndefined();
    });

    it("returns nothing with no products", () => {
        expect(
            getMortgageFacts(
                scenario((raw) => {
                    raw.products = [];
                }),
            ),
        ).toBeUndefined();
    });

    it("rejects a malformed drawdown date at the schema", () => {
        const raw = structuredClone(example);
        raw.borrowing.drawdownDate = "2026-13";
        expect(ScenarioSchema.safeParse(raw).success).toBe(false);
    });
});

describe("loanForPrice", () => {
    const borrowing = ScenarioSchema.parse(example).borrowing;

    it("borrows the LTV of the price", () => {
        expect(loanForPrice(borrowing, 300_000)).toEqual({
            loan: 270_000,
            capped: false,
        });
    });

    it("stops at the borrowing cap", () => {
        expect(loanForPrice(borrowing, 400_000)).toEqual({
            loan: 300_000,
            capped: true,
        });
    });
});

describe("allowanceIsNil", () => {
    it.each([
        [{ type: "flat", amount: 0 }, true],
        [{ type: "flat", amount: 5_000 }, false],
        [{ type: "percentOfBalance", percent: 0 }, true],
        [{ type: "percentOfPayment", percent: 0 }, true],
        [{ type: "percentOfPayment", percent: 0, minMonthly: 65 }, false],
        [{ type: "unlimited" }, false],
        [undefined, false],
    ] as const)("%o is nil: %s", (allowance, nil) => {
        expect(allowanceIsNil(allowance)).toBe(nil);
    });
});

describe("dates", () => {
    const facts = makeFacts({ drawdown: { year: 2026, month: 12 } });

    it("puts mortgage month N N months after drawdown", () => {
        expect(dateForMonth(facts, 48)).toEqual({ year: 2030, month: 12 });
        expect(dateForMonth(facts, 1)).toEqual({ year: 2027, month: 1 });
        expect(describeMonth(facts, 48)).toBe("December 2030");
    });

    it("falls back to years into the mortgage", () => {
        const undated = makeFacts();
        expect(dateForMonth(undated, 48)).toBeUndefined();
        expect(describeMonth(undated, 48)).toBe("year 4");
        expect(describeMonth(undated, 49)).toBe("year 5");
        expect(describeMonth(undated, 0)).toBe("year 1");
    });

    it("counts months elapsed from drawdown", () => {
        expect(monthsElapsed(facts, new Date(2026, 11, 31))).toBe(0);
        expect(monthsElapsed(facts, new Date(2027, 5, 1))).toBe(6);
        expect(monthsElapsed(facts, new Date(2026, 8, 1))).toBe(-3);
        expect(monthsElapsed(makeFacts(), new Date())).toBeUndefined();
    });

    it("starts a plan at today, within the term", () => {
        expect(planStartMonth(facts, new Date(2027, 5, 1))).toBe(6);
        expect(planStartMonth(facts, new Date(2020, 0, 1))).toBe(0);
        expect(planStartMonth(facts, new Date(2080, 0, 1))).toBe(360);
        expect(planStartMonth(makeFacts(), new Date())).toBe(0);
    });
});

describe("getPositionToday", () => {
    const facts = makeFacts({ drawdown: { year: 2026, month: 12 } });

    it("cannot place today without a drawdown date", () => {
        expect(getPositionToday(makeFacts(), new Date())).toEqual({
            status: "undated",
        });
    });

    it("counts down to a drawdown still ahead", () => {
        expect(getPositionToday(facts, new Date(2026, 9, 15))).toEqual({
            status: "not-drawn",
            monthsUntilDrawdown: 2,
        });
    });

    it("owes the whole loan in the month of drawdown", () => {
        expect(getPositionToday(facts, new Date(2026, 11, 20))).toMatchObject({
            status: "repaying",
            monthsElapsed: 0,
            balance: 200_000,
            capitalRepaid: 0,
            interestPaid: 0,
            ltvPercent: 80,
            monthsLeftOnFix: 48,
            monthsLeftOnTerm: 360,
        });
    });

    it("follows the scheduled repayments", () => {
        const position = getPositionToday(facts, new Date(2028, 11, 1));
        const schedule = amortise(loanInput(facts));
        const interest = schedule.months
            .slice(0, 24)
            .reduce((sum, m) => sum + m.interest, 0);

        if (position.status !== "repaying") throw new Error("repaying");
        expect(position.monthsElapsed).toBe(24);
        expect(position.balance).toBeCloseTo(balanceAtMonth(schedule, 24), 6);
        expect(position.capitalRepaid).toBeCloseTo(
            200_000 - position.balance,
            6,
        );
        expect(position.interestPaid).toBeCloseTo(interest, 6);
        expect(position.monthsLeftOnFix).toBe(24);
    });

    it("has no time left on a fix that has ended", () => {
        const position = getPositionToday(facts, new Date(2032, 0, 1));
        if (position.status !== "repaying") throw new Error("repaying");
        expect(position.monthsLeftOnFix).toBe(0);
    });

    it("is repaid after the term", () => {
        const position = getPositionToday(facts, new Date(2060, 0, 1));
        expect(position).toMatchObject({
            status: "repaid",
            monthsLeftOnTerm: 0,
        });
        if (position.status === "repaid") {
            expect(position.balance).toBeCloseTo(0, 4);
        }
    });
});

describe("monthlyHouseCost", () => {
    it("adds monthly equivalents of running costs to the payment", () => {
        const cost = monthlyHouseCost(1_000, [
            {
                id: "insurance",
                label: "Insurance",
                amount: 600,
                frequency: "annual",
                category: "insurance",
                confirmed: true,
            },
            {
                id: "energy",
                label: "Energy",
                amount: 150,
                frequency: "monthly",
                category: "energy",
            },
        ]);

        expect(cost.lines).toEqual([
            {
                id: "insurance",
                label: "Insurance",
                monthly: 50,
                confirmed: true,
            },
            { id: "energy", label: "Energy", monthly: 150, confirmed: false },
        ]);
        expect(cost.runningCosts).toBe(200);
        expect(cost.total).toBe(1_200);
        expect(cost.hasEstimates).toBe(true);
    });

    it("is just the payment with no running costs", () => {
        expect(monthlyHouseCost(900, [])).toMatchObject({
            total: 900,
            hasEstimates: false,
        });
    });
});
