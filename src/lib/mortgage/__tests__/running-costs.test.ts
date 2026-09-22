import { describe, expect, it } from "vitest";
import {
    calculateAffordabilityHeadroom,
    calculateOwnershipCost,
    maintenanceSinkingFund,
    projectRunningCosts,
    summariseByCategory,
    toAnnualAmount,
    toMonthlyAmount,
    totalMonthlyRunningCosts,
} from "@/lib/mortgage/running-costs";
import type { RunningCostItem } from "@/lib/schemas/scenario";

const heating: RunningCostItem = {
    id: "heating",
    label: "Heating and electricity",
    amount: 265,
    frequency: "monthly",
    category: "energy",
};

const insurance: RunningCostItem = {
    id: "insurance",
    label: "Home insurance",
    amount: 1000,
    frequency: "annual",
    category: "insurance",
};

const lpt: RunningCostItem = {
    id: "lpt",
    label: "Local Property Tax",
    amount: 30,
    frequency: "monthly",
    category: "tax",
};

describe("toMonthlyAmount / toAnnualAmount", () => {
    it("converts annual items to monthly", () => {
        expect(toMonthlyAmount(insurance)).toBeCloseTo(83.33, 2);
    });

    it("leaves monthly items alone", () => {
        expect(toMonthlyAmount(heating)).toBe(265);
    });

    it("converts monthly items to annual", () => {
        expect(toAnnualAmount(heating)).toBe(3180);
        expect(toAnnualAmount(insurance)).toBe(1000);
    });
});

describe("totalMonthlyRunningCosts", () => {
    it("sums mixed frequencies", () => {
        expect(totalMonthlyRunningCosts([heating, insurance, lpt])).toBeCloseTo(
            378.33,
            2,
        );
    });

    it("returns zero for no items", () => {
        expect(totalMonthlyRunningCosts([])).toBe(0);
    });
});

describe("summariseByCategory", () => {
    it("groups by category and sorts by size", () => {
        const summary = summariseByCategory([heating, insurance, lpt]);

        expect(summary[0].category).toBe("energy");
        expect(summary[0].monthly).toBe(265);
        expect(summary.map((s) => s.category)).toEqual([
            "energy",
            "insurance",
            "tax",
        ]);
    });

    it("shares sum to 100%", () => {
        const summary = summariseByCategory([heating, insurance, lpt]);
        const total = summary.reduce((sum, s) => sum + s.sharePercent, 0);

        expect(total).toBeCloseTo(100, 6);
    });

    it("handles an empty list", () => {
        expect(summariseByCategory([])).toEqual([]);
    });
});

describe("projectRunningCosts", () => {
    it("charges year one at today's prices", () => {
        const projection = projectRunningCosts([heating], {
            years: 3,
            defaultInflationRate: 3,
        });

        expect(projection.years[0].monthly).toBe(265);
        expect(projection.startingMonthly).toBe(265);
    });

    it("compounds inflation annually", () => {
        const projection = projectRunningCosts([heating], {
            years: 3,
            defaultInflationRate: 3,
        });

        expect(projection.years[1].monthly).toBeCloseTo(265 * 1.03, 6);
        expect(projection.years[2].monthly).toBeCloseTo(265 * 1.03 ** 2, 6);
    });

    it("lets an item override the default inflation rate", () => {
        const volatileEnergy = { ...heating, inflationRate: 6 };
        const projection = projectRunningCosts([volatileEnergy, lpt], {
            years: 2,
            defaultInflationRate: 2,
        });

        expect(projection.years[1].monthly).toBeCloseTo(
            265 * 1.06 + 30 * 1.02,
            6,
        );
    });

    it("accumulates a running total", () => {
        const projection = projectRunningCosts([lpt], {
            years: 2,
            defaultInflationRate: 0,
        });

        expect(projection.years[0].cumulative).toBe(360);
        expect(projection.years[1].cumulative).toBe(720);
        expect(projection.total).toBe(720);
    });

    it("returns zeros for an empty cost list", () => {
        const projection = projectRunningCosts([], { years: 2 });

        expect(projection.total).toBe(0);
        expect(projection.startingMonthly).toBe(0);
    });
});

describe("maintenanceSinkingFund", () => {
    it("sizes the fund as a share of value", () => {
        const fund = maintenanceSinkingFund(330_000, 1.5);

        expect(fund.annual).toBe(4950);
        expect(fund.monthly).toBeCloseTo(412.5, 2);
    });
});

describe("calculateOwnershipCost", () => {
    it("combines mortgage and running costs year by year", () => {
        const running = projectRunningCosts([lpt], {
            years: 2,
            defaultInflationRate: 0,
        });
        const summary = calculateOwnershipCost([12_000, 12_000], running);

        expect(summary.totalMortgage).toBe(24_000);
        expect(summary.totalRunning).toBe(720);
        expect(summary.total).toBe(24_720);
        expect(summary.years[0].monthlyAverage).toBeCloseTo(1030, 2);
    });

    it("pads the shorter series with zeros", () => {
        const running = projectRunningCosts([lpt], {
            years: 4,
            defaultInflationRate: 0,
        });
        const summary = calculateOwnershipCost([12_000], running);

        expect(summary.years).toHaveLength(4);
        expect(summary.years[3].mortgage).toBe(0);
        expect(summary.years[3].running).toBe(360);
    });

    it("reports the running cost share", () => {
        const running = projectRunningCosts([lpt], {
            years: 1,
            defaultInflationRate: 0,
        });
        const summary = calculateOwnershipCost([3600], running);

        expect(summary.runningCostSharePercent).toBeCloseTo(9.09, 2);
    });
});

describe("calculateAffordabilityHeadroom", () => {
    it("computes headroom and ratio", () => {
        const result = calculateAffordabilityHeadroom(6900, 1400, 400);

        expect(result.headroom).toBe(5100);
        expect(result.housingCostRatioPercent).toBeCloseTo(26.09, 2);
        expect(result.withinComfortableRatio).toBe(true);
    });

    it("flags housing costs above 35% of net income", () => {
        const result = calculateAffordabilityHeadroom(3000, 1000, 200);

        expect(result.withinComfortableRatio).toBe(false);
    });

    it("handles zero income without dividing by zero", () => {
        const result = calculateAffordabilityHeadroom(0, 1000, 200);

        expect(result.housingCostRatioPercent).toBe(0);
        expect(result.headroom).toBe(-1200);
    });
});
