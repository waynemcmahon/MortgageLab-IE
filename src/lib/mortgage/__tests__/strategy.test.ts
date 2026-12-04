import { describe, expect, it } from "vitest";
import { calculateMonthlyPayment } from "@/lib/mortgage/calculations";
import {
    analyseSwitch,
    assessProductRobustness,
    buildRateSegments,
    calculateGreenUpgradePayback,
    calculateProductCost,
    type ProductLike,
} from "@/lib/mortgage/strategy";

const LOAN = 297_000;
const TERM = 33 * 12;

const aibHighValue: ProductLike = {
    id: "aib-hv-fixed-4yr",
    lender: "AIB",
    name: "Higher Value 4 Year Fixed",
    rate: 3.6,
    followOnRate: 4.15,
    fixedTermYears: 4,
    overpaymentAllowance: { type: "flat", amount: 5000 },
};

const aibVariable: ProductLike = {
    id: "aib-variable",
    lender: "AIB",
    name: "Variable Rate",
    rate: 4.15,
    overpaymentAllowance: { type: "unlimited" },
};

describe("buildRateSegments", () => {
    it("splits a fixed product into fixed and follow-on periods", () => {
        const segments = buildRateSegments(aibHighValue, TERM);

        expect(segments).toHaveLength(2);
        expect(segments[0]).toMatchObject({ rate: 3.6, months: 48 });
        expect(segments[1]).toMatchObject({ rate: 4.15, months: 0 });
    });

    it("adds the refix shock to the follow-on rate only", () => {
        const segments = buildRateSegments(aibHighValue, TERM, 1);

        expect(segments[0].rate).toBe(3.6);
        expect(segments[1].rate).toBeCloseTo(5.15, 6);
    });

    it("returns a single segment for a variable product", () => {
        const segments = buildRateSegments(aibVariable, TERM);

        expect(segments).toHaveLength(1);
        expect(segments[0].rate).toBe(4.15);
    });

    it("returns a single segment when the fix outlasts the term", () => {
        const longFix: ProductLike = { ...aibHighValue, fixedTermYears: 40 };

        expect(buildRateSegments(longFix, TERM)).toHaveLength(1);
    });
});

describe("calculateProductCost", () => {
    it("computes the payment during the fixed period", () => {
        const cost = calculateProductCost({
            product: aibHighValue,
            loanAmount: LOAN,
            termMonths: TERM,
        });

        expect(cost.initialMonthlyPayment).toBeCloseTo(
            calculateMonthlyPayment(LOAN, 3.6, TERM),
            2,
        );
    });

    it("reports a higher payment after refix onto a dearer rate", () => {
        const cost = calculateProductCost({
            product: aibHighValue,
            loanAmount: LOAN,
            termMonths: TERM,
        });

        expect(cost.followOnMonthlyPayment).toBeGreaterThan(
            cost.initialMonthlyPayment,
        );
    });

    it("has no follow-on payment for a variable product", () => {
        const cost = calculateProductCost({
            product: aibVariable,
            loanAmount: LOAN,
            termMonths: TERM,
        });

        expect(cost.followOnMonthlyPayment).toBeUndefined();
    });

    it("costs more under a rate shock", () => {
        const base = calculateProductCost({
            product: aibHighValue,
            loanAmount: LOAN,
            termMonths: TERM,
        });
        const shocked = calculateProductCost({
            product: aibHighValue,
            loanAmount: LOAN,
            termMonths: TERM,
            refixShock: 2,
        });

        expect(shocked.totalRepayable).toBeGreaterThan(base.totalRepayable);
    });

    it("expresses interest as a cost of credit percentage", () => {
        const cost = calculateProductCost({
            product: aibHighValue,
            loanAmount: LOAN,
            termMonths: TERM,
        });

        expect(cost.costOfCreditPercent).toBeCloseTo(
            (cost.totalInterest / LOAN) * 100,
            6,
        );
    });

    it("cuts total interest when overpaying", () => {
        const base = calculateProductCost({
            product: aibVariable,
            loanAmount: LOAN,
            termMonths: TERM,
        });
        const overpaid = calculateProductCost({
            product: aibVariable,
            loanAmount: LOAN,
            termMonths: TERM,
            monthlyOverpayment: 500,
        });

        expect(overpaid.totalInterest).toBeLessThan(base.totalInterest);
    });
});

describe("assessProductRobustness", () => {
    it("scores a product across every shock", () => {
        const result = assessProductRobustness({
            product: aibHighValue,
            loanAmount: LOAN,
            termMonths: TERM,
            refixShocks: [0, 1, 2],
        });

        expect(result.byShock).toHaveLength(3);
        expect(result.expectedTotalRepayable).toBeGreaterThan(
            result.bestCaseTotalRepayable,
        );
        expect(result.expectedTotalRepayable).toBeLessThan(
            result.worstCaseTotalRepayable,
        );
    });

    it("gives a longer fix less rate exposure", () => {
        const shortFix = assessProductRobustness({
            product: { ...aibHighValue, fixedTermYears: 2, rate: 3.55 },
            loanAmount: LOAN,
            termMonths: TERM,
            refixShocks: [0, 1, 2],
        });
        const longFix = assessProductRobustness({
            product: { ...aibHighValue, fixedTermYears: 10, rate: 4.2 },
            loanAmount: LOAN,
            termMonths: TERM,
            refixShocks: [0, 1, 2],
        });

        expect(longFix.rateExposure).toBeLessThan(shortFix.rateExposure);
    });

    it("gives a variable product no rate exposure to a refix shock", () => {
        const result = assessProductRobustness({
            product: aibVariable,
            loanAmount: LOAN,
            termMonths: TERM,
            refixShocks: [0, 1, 2],
        });

        expect(result.rateExposure).toBe(0);
    });
});

describe("analyseSwitch", () => {
    it("computes the monthly saving from a lower rate", () => {
        const result = analyseSwitch({
            balance: 260_000,
            remainingMonths: 29 * 12,
            currentRate: 4.15,
            newRate: 3.4,
            switchingCosts: 1585,
        });

        expect(result.monthlySaving).toBeGreaterThan(0);
        expect(result.worthwhile).toBe(true);
    });

    it("counts cashback against the switching cost", () => {
        const withoutCashback = analyseSwitch({
            balance: 260_000,
            remainingMonths: 29 * 12,
            currentRate: 4.15,
            newRate: 3.4,
            switchingCosts: 1585,
        });
        const withCashback = analyseSwitch({
            balance: 260_000,
            remainingMonths: 29 * 12,
            currentRate: 4.15,
            newRate: 3.4,
            switchingCosts: 1585,
            cashback: 2000,
        });

        expect(withCashback.netSwitchingCost).toBeLessThan(0);
        expect(withCashback.netInterestSaving).toBeGreaterThan(
            withoutCashback.netInterestSaving,
        );
    });

    it("reports zero payback when cashback covers the costs", () => {
        const result = analyseSwitch({
            balance: 260_000,
            remainingMonths: 29 * 12,
            currentRate: 4.15,
            newRate: 3.4,
            switchingCosts: 1585,
            cashback: 2000,
        });

        expect(result.paybackMonths).toBe(0);
    });

    it("is not worthwhile when the new rate is higher", () => {
        const result = analyseSwitch({
            balance: 260_000,
            remainingMonths: 29 * 12,
            currentRate: 3.4,
            newRate: 4.15,
            switchingCosts: 1585,
        });

        expect(result.worthwhile).toBe(false);
        expect(result.paybackMonths).toBeUndefined();
    });
});

describe("calculateGreenUpgradePayback", () => {
    it("pays back faster when energy savings are counted", () => {
        const mortgageOnly = calculateGreenUpgradePayback({
            balanceAtRefix: 270_000,
            remainingMonths: 29 * 12,
            standardRate: 3.85,
            rateReduction: 0.45,
            netCost: 20_000,
        });
        const withEnergy = calculateGreenUpgradePayback({
            balanceAtRefix: 270_000,
            remainingMonths: 29 * 12,
            standardRate: 3.85,
            rateReduction: 0.45,
            netCost: 20_000,
            monthlyEnergySaving: 120,
        });

        expect(withEnergy.paybackMonths).toBeLessThan(
            mortgageOnly.paybackMonths as number,
        );
    });

    it("reports the mortgage saving separately from the energy saving", () => {
        const result = calculateGreenUpgradePayback({
            balanceAtRefix: 270_000,
            remainingMonths: 29 * 12,
            standardRate: 3.85,
            rateReduction: 0.45,
            netCost: 20_000,
            monthlyEnergySaving: 120,
        });

        expect(result.monthlyEnergySaving).toBe(120);
        expect(result.totalMonthlySaving).toBeCloseTo(
            result.monthlyMortgageSaving + 120,
            6,
        );
    });

    it("has no payback when the rate cut is zero and energy is unchanged", () => {
        const result = calculateGreenUpgradePayback({
            balanceAtRefix: 270_000,
            remainingMonths: 29 * 12,
            standardRate: 3.85,
            rateReduction: 0,
            netCost: 20_000,
        });

        expect(result.paybackMonths).toBeUndefined();
        expect(result.worthwhile).toBe(false);
    });

    it("converts payback months to years", () => {
        const result = calculateGreenUpgradePayback({
            balanceAtRefix: 270_000,
            remainingMonths: 29 * 12,
            standardRate: 3.85,
            rateReduction: 0.45,
            netCost: 20_000,
            monthlyEnergySaving: 120,
        });

        expect(result.paybackYears).toBeCloseTo(
            (result.paybackMonths as number) / 12,
            6,
        );
    });
});
