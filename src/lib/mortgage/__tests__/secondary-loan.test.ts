import { describe, expect, it } from "vitest";
import { calculateMonthlyPayment } from "@/lib/mortgage/calculations";
import {
    averageOutgoing,
    paymentInMonth,
    projectCombinedOutgoings,
    type SimpleLoan,
    summariseSimpleLoan,
    summariseUpgradeCost,
} from "@/lib/mortgage/secondary-loan";

/** A home energy upgrade loan: €9,000 at 2.99% over 5 years. */
const energyLoan: SimpleLoan = {
    label: "Energy loan",
    principal: 9000,
    annualRate: 2.99,
    termMonths: 60,
};

describe("summariseSimpleLoan", () => {
    it("matches the standard payment formula", () => {
        const summary = summariseSimpleLoan(energyLoan);

        expect(summary.monthlyPayment).toBeCloseTo(
            calculateMonthlyPayment(9000, 2.99, 60),
            2,
        );
        // Roughly €160/month.
        expect(summary.monthlyPayment).toBeCloseTo(162, 0);
    });

    it("defaults to starting in month one", () => {
        const summary = summariseSimpleLoan(energyLoan);

        expect(summary.startMonth).toBe(1);
        expect(summary.endMonth).toBe(60);
    });

    it("honours a later start month", () => {
        const summary = summariseSimpleLoan({ ...energyLoan, startMonth: 7 });

        expect(summary.startMonth).toBe(7);
        expect(summary.endMonth).toBe(66);
    });

    it("splits total repayable into principal and interest", () => {
        const summary = summariseSimpleLoan(energyLoan);

        expect(summary.totalInterest).toBeCloseTo(
            summary.totalRepayable - 9000,
            6,
        );
        expect(summary.totalInterest).toBeGreaterThan(0);
    });
});

describe("paymentInMonth", () => {
    const summary = summariseSimpleLoan({ ...energyLoan, startMonth: 7 });

    it("charges nothing before it starts", () => {
        expect(paymentInMonth(summary, 6)).toBe(0);
    });

    it("charges on the first and last month", () => {
        expect(paymentInMonth(summary, 7)).toBeGreaterThan(0);
        expect(paymentInMonth(summary, 66)).toBeGreaterThan(0);
    });

    it("charges nothing after it ends", () => {
        expect(paymentInMonth(summary, 67)).toBe(0);
    });
});

describe("projectCombinedOutgoings", () => {
    const mortgage = () => 1103;

    it("sums the mortgage, loans and fixed costs", () => {
        const result = projectCombinedOutgoings({
            months: 72,
            mortgagePaymentForMonth: mortgage,
            secondaryLoans: [energyLoan],
            fixedMonthlyCosts: { Insurance: 70 },
        });

        const first = result.months[0];
        expect(first.components.Mortgage).toBe(1103);
        expect(first.components.Insurance).toBe(70);
        expect(first.total).toBeCloseTo(1103 + 70 + 162, 0);
    });

    it("steps down when the secondary loan finishes", () => {
        const result = projectCombinedOutgoings({
            months: 72,
            mortgagePaymentForMonth: mortgage,
            secondaryLoans: [energyLoan],
            fixedMonthlyCosts: { Insurance: 70 },
        });

        expect(result.steps).toHaveLength(1);
        expect(result.steps[0].month).toBe(61);
        expect(result.steps[0].change).toBeLessThan(0);
        expect(result.steps[0].reason).toContain("Energy loan finished");
    });

    it("settles at the cost once every loan has gone", () => {
        const result = projectCombinedOutgoings({
            months: 72,
            mortgagePaymentForMonth: mortgage,
            secondaryLoans: [energyLoan],
            fixedMonthlyCosts: { Insurance: 70 },
        });

        expect(result.settledTotal).toBe(1173);
        expect(result.peakTotal).toBeGreaterThan(result.settledTotal);
    });

    it("records a step when a loan starts late", () => {
        const result = projectCombinedOutgoings({
            months: 72,
            mortgagePaymentForMonth: mortgage,
            secondaryLoans: [{ ...energyLoan, startMonth: 7 }],
        });

        expect(result.steps[0].month).toBe(7);
        expect(result.steps[0].reason).toContain("Energy loan started");
        expect(result.steps[0].change).toBeGreaterThan(0);
    });

    it("attributes an unexplained change to the mortgage", () => {
        const result = projectCombinedOutgoings({
            months: 60,
            // A rate change at month 49.
            mortgagePaymentForMonth: (month) => (month <= 48 ? 1103 : 1250),
        });

        expect(result.steps).toHaveLength(1);
        expect(result.steps[0].reason).toBe("mortgage payment changed");
    });

    it("works with no secondary loans at all", () => {
        const result = projectCombinedOutgoings({
            months: 12,
            mortgagePaymentForMonth: mortgage,
        });

        expect(result.steps).toHaveLength(0);
        expect(result.startingTotal).toBe(1103);
        expect(result.settledTotal).toBe(1103);
    });
});

describe("averageOutgoing", () => {
    it("averages over the requested range", () => {
        const result = projectCombinedOutgoings({
            months: 72,
            mortgagePaymentForMonth: () => 1103,
            secondaryLoans: [energyLoan],
            fixedMonthlyCosts: { Insurance: 70 },
        });

        // Years 1-5 carry the loan, year 6 does not.
        expect(averageOutgoing(result, 1, 60)).toBeGreaterThan(
            averageOutgoing(result, 61, 72),
        );
    });

    it("returns zero for an empty range", () => {
        const result = projectCombinedOutgoings({
            months: 12,
            mortgagePaymentForMonth: () => 1103,
        });

        expect(averageOutgoing(result, 50, 60)).toBe(0);
    });
});

describe("summariseUpgradeCost", () => {
    const phases = [
        {
            id: "attic",
            label: "Attic insulation",
            costLow: 1500,
            costHigh: 2500,
            grant: 2000,
        },
        {
            id: "doors",
            label: "External doors",
            costLow: 2500,
            costHigh: 3500,
            grant: 1600,
        },
        {
            id: "controls",
            label: "Heating controls",
            costLow: 1500,
            costHigh: 2000,
            grant: 700,
        },
    ];

    it("totals gross cost and grants separately", () => {
        const summary = summariseUpgradeCost(phases);

        expect(summary.grossLow).toBe(5500);
        expect(summary.grossHigh).toBe(8000);
        expect(summary.totalGrants).toBe(4300);
    });

    it("floors a phase's net cost at zero when the grant exceeds it", () => {
        const summary = summariseUpgradeCost(phases);
        const attic = summary.phases.find((p) => p.id === "attic");

        // €1,500 of work against a €2,000 grant is not a €500 profit.
        expect(attic?.netLow).toBe(0);
        expect(attic?.netHigh).toBe(500);
    });

    it("reports upfront funding as the gross high, not the net", () => {
        const summary = summariseUpgradeCost(phases);

        // Grants are refunded after the works, so the gross has to be funded.
        expect(summary.upfrontFunding).toBe(8000);
        expect(summary.netHigh).toBeLessThan(summary.upfrontFunding);
    });

    it("handles an empty plan", () => {
        const summary = summariseUpgradeCost([]);

        expect(summary.grossLow).toBe(0);
        expect(summary.netHigh).toBe(0);
    });
});
