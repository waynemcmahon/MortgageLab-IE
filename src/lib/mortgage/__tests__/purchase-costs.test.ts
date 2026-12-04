import { describe, expect, it } from "vitest";
import {
    assessCashBuffer,
    calculateCashToClose,
    calculateClosingCosts,
    calculateContingencyExposure,
    calculateReserve,
    calculateValuationShortfall,
    findMaxAffordablePrice,
} from "@/lib/mortgage/purchase-costs";
import type { Contingency, CostItem } from "@/lib/schemas/scenario";

const closingItems: CostItem[] = [
    { id: "solicitor", label: "Solicitor", amount: 3000, frequency: "once" },
    {
        id: "survey",
        label: "Structural survey",
        amount: 650,
        amountHigh: 800,
        frequency: "once",
    },
    {
        id: "valuation",
        label: "Bank valuation",
        amount: 185,
        frequency: "once",
    },
];

describe("calculateClosingCosts", () => {
    it("prepends stamp duty at 1% below €1m", () => {
        const costs = calculateClosingCosts(330_000, closingItems);

        expect(costs.lines[0].id).toBe("stamp-duty");
        expect(costs.lines[0].low).toBe(3300);
    });

    it("totals the low and high ends of quoted ranges", () => {
        const costs = calculateClosingCosts(330_000, closingItems);

        expect(costs.low).toBe(3300 + 3000 + 650 + 185);
        expect(costs.high).toBe(3300 + 3000 + 800 + 185);
    });

    it("works with no extra items", () => {
        const costs = calculateClosingCosts(330_000, []);

        expect(costs.low).toBe(3300);
        expect(costs.lines).toHaveLength(1);
    });
});

describe("calculateCashToClose", () => {
    it("adds the deposit to the closing costs", () => {
        const closingCosts = calculateClosingCosts(330_000, closingItems);
        const cash = calculateCashToClose({
            purchasePrice: 330_000,
            loanAmount: 297_000,
            closingCosts,
        });

        expect(cash.deposit).toBe(33_000);
        expect(cash.low).toBe(33_000 + closingCosts.low);
        expect(cash.high).toBe(33_000 + closingCosts.high);
    });

    it("grows the deposit when the loan is capped below max LTV", () => {
        const closingCosts = calculateClosingCosts(380_000, []);
        const cash = calculateCashToClose({
            purchasePrice: 380_000,
            loanAmount: 330_000,
            closingCosts,
        });

        expect(cash.deposit).toBe(50_000);
    });

    it("never returns a negative deposit", () => {
        const cash = calculateCashToClose({
            purchasePrice: 100_000,
            loanAmount: 150_000,
            closingCosts: calculateClosingCosts(100_000, []),
        });

        expect(cash.deposit).toBe(0);
    });
});

describe("calculateContingencyExposure", () => {
    const works: Contingency[] = [
        {
            id: "kitchen",
            label: "Kitchen removal",
            amount: 2000,
            frequency: "once",
            likelihood: 1,
        },
        {
            id: "septic",
            label: "Septic tank",
            amount: 8000,
            amountHigh: 18_000,
            frequency: "once",
            likelihood: 0.5,
        },
    ];

    it("counts only certain items as planned spend", () => {
        expect(calculateContingencyExposure(works).planned).toBe(2000);
    });

    it("weights the expected total by likelihood", () => {
        // 2000 + 0.5 * midpoint(8000, 18000)
        expect(calculateContingencyExposure(works).expected).toBe(2000 + 6500);
    });

    it("takes the high end of every item for the worst case", () => {
        expect(calculateContingencyExposure(works).worstCase).toBe(20_000);
    });

    it("returns zeros for no works", () => {
        expect(calculateContingencyExposure([])).toEqual({
            planned: 0,
            expected: 0,
            worstCase: 0,
        });
    });
});

describe("assessCashBuffer", () => {
    it("passes when cash covers everything plus the buffer", () => {
        const result = assessCashBuffer({
            cashAvailable: 60_000,
            cashToClose: 40_135,
            postPurchaseWorks: 2400,
            minimumBuffer: 15_000,
        });

        expect(result.passes).toBe(true);
        expect(result.remaining).toBe(17_465);
        expect(result.surplus).toBe(2465);
    });

    it("fails when the buffer is breached", () => {
        const result = assessCashBuffer({
            cashAvailable: 60_000,
            cashToClose: 53_000,
            postPurchaseWorks: 10_000,
            minimumBuffer: 15_000,
        });

        expect(result.passes).toBe(false);
        expect(result.surplus).toBeLessThan(0);
    });

    it("says how long a shortfall takes to save back", () => {
        const result = assessCashBuffer({
            cashAvailable: 60_000,
            cashToClose: 55_000,
            postPurchaseWorks: 5000,
            minimumBuffer: 15_000,
            monthlySaving: 1500,
        });

        expect(result.monthsToRestore).toBe(10);
    });

    it("reports zero months to restore when it already passes", () => {
        const result = assessCashBuffer({
            cashAvailable: 60_000,
            cashToClose: 20_000,
            postPurchaseWorks: 0,
            minimumBuffer: 15_000,
            monthlySaving: 1500,
        });

        expect(result.monthsToRestore).toBe(0);
    });
});

describe("findMaxAffordablePrice", () => {
    it("stops before the buffer is breached", () => {
        const result = findMaxAffordablePrice({
            cashAvailable: 60_000,
            minimumBuffer: 15_000,
            borrowingCap: 330_000,
            maxLtvPercent: 90,
            fixedClosingCosts: 4000,
            postPurchaseWorks: 2400,
        });

        expect(result.maxPrice).toBeGreaterThan(0);
        expect(result.bufferAtMaxPrice).toBeGreaterThanOrEqual(15_000);
    });

    it("names the binding constraint", () => {
        const result = findMaxAffordablePrice({
            cashAvailable: 60_000,
            minimumBuffer: 15_000,
            borrowingCap: 330_000,
            maxLtvPercent: 90,
            fixedClosingCosts: 4000,
            postPurchaseWorks: 2400,
        });

        expect(["buffer", "borrowing-cap", "both"]).toContain(
            result.bindingConstraint,
        );
    });

    it("lets a bigger cash pile buy a more expensive house", () => {
        const base = {
            minimumBuffer: 15_000,
            borrowingCap: 330_000,
            maxLtvPercent: 90,
            fixedClosingCosts: 4000,
            postPurchaseWorks: 0,
        };
        const modest = findMaxAffordablePrice({
            ...base,
            cashAvailable: 60_000,
        });
        const rich = findMaxAffordablePrice({
            ...base,
            cashAvailable: 120_000,
        });

        expect(rich.maxPrice).toBeGreaterThan(modest.maxPrice);
    });

    it("caps the loan at the borrowing cap", () => {
        const result = findMaxAffordablePrice({
            cashAvailable: 200_000,
            minimumBuffer: 15_000,
            borrowingCap: 330_000,
            maxLtvPercent: 90,
            fixedClosingCosts: 4000,
            postPurchaseWorks: 0,
        });

        expect(result.loanAtMaxPrice).toBeLessThanOrEqual(330_000);
    });
});

describe("calculateValuationShortfall", () => {
    // A €400,000 purchase with a 20% deposit: borrowing €320,000 against a
    // lender limit of 90%, so the limit only bites once the valuation drops
    // below €355,556.
    const base = {
        purchasePrice: 400_000,
        requestedLoan: 320_000,
        maxLtvPercent: 90,
        plannedDepositCash: 80_000,
    };

    it("leaves a large deposit unaffected while the lender's limit still covers the loan", () => {
        const [result] = calculateValuationShortfall({
            ...base,
            valuations: [360_000],
        });

        // 90% of €360,000 is €324,000, still above the €320,000 wanted.
        expect(result.shortfall).toBe(0);
        expect(result.coveredByPlannedCash).toBe(true);
    });

    it("prices the shortfall once the limit bites", () => {
        const [result] = calculateValuationShortfall({
            ...base,
            valuations: [340_000],
        });

        // 90% of €340,000 is €306,000: €14,000 short.
        expect(result.maxLoan).toBe(306_000);
        expect(result.shortfall).toBe(14_000);
        expect(result.coveredByPlannedCash).toBe(false);
    });

    it("grows the shortfall as the valuation falls", () => {
        const results = calculateValuationShortfall({
            ...base,
            valuations: [360_000, 340_000, 320_000],
        });
        const shortfalls = results.map((r) => r.shortfall);

        expect(shortfalls).toEqual([0, 14_000, 32_000]);
    });

    it("raises the deposit required by exactly the shortfall", () => {
        const [full, low] = calculateValuationShortfall({
            ...base,
            valuations: [400_000, 320_000],
        });

        expect(low.depositRequired - full.depositRequired).toBeCloseTo(
            low.shortfall,
            6,
        );
    });

    it("uses the price, not the valuation, when the valuation comes in high", () => {
        const [result] = calculateValuationShortfall({
            ...base,
            valuations: [500_000],
        });

        // Lenders advance on the lower of the two.
        expect(result.maxLoan).toBe(360_000);
        expect(result.shortfall).toBe(0);
    });
});

describe("calculateReserve", () => {
    const base = {
        cashAvailable: 80_000,
        deposit: 40_000,
        closingCosts: 7000,
    };

    it("leaves what the deposit and closing costs do not take", () => {
        const reserve = calculateReserve(base);

        expect(reserve.afterClosing).toBe(33_000);
        expect(reserve.afterRelease).toBe(33_000);
        expect(reserve.deployable).toBe(33_000);
    });

    it("adds money released after closing without counting it on the day", () => {
        const reserve = calculateReserve({
            ...base,
            releasedAfterClosing: 6000,
        });

        expect(reserve.afterClosing).toBe(33_000);
        expect(reserve.afterRelease).toBe(39_000);
    });

    it("sets the emergency fund aside before anything is deployable", () => {
        const reserve = calculateReserve({ ...base, emergencyFund: 5000 });

        expect(reserve.deployable).toBe(28_000);
    });

    it("never reports a negative deployable reserve", () => {
        const reserve = calculateReserve({
            ...base,
            cashAvailable: 48_000,
            emergencyFund: 5000,
        });

        expect(reserve.afterClosing).toBe(1000);
        expect(reserve.deployable).toBe(0);
    });
});
