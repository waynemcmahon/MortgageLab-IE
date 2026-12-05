import type { PlanSettings } from "@/lib/schemas/plan";
import type { MortgageFacts } from "../facts";

/** A fictional 4-year fix on a 30-year loan, with no fee-free allowance. */
export function makeFacts(
    overrides: Partial<MortgageFacts> = {},
): MortgageFacts {
    return {
        lender: "Test Lender",
        productName: "4 Year Fixed",
        principal: 200_000,
        termMonths: 360,
        rate: 3.5,
        fixedMonths: 48,
        followOnRate: 4,
        allowance: { type: "flat", amount: 0 },
        scheduledPayment: 898.09,
        propertyPrice: 250_000,
        ltvAtDrawdownPercent: 80,
        switchingLtvPercent: 80,
        ...overrides,
    };
}

/** Settings that do nothing: the plan should equal the baseline. */
export function nothingSettings(
    overrides: Partial<PlanSettings> = {},
): PlanSettings {
    return {
        reserve: 0,
        monthlySaving: 0,
        monthlyOverpaymentDuringFix: 0,
        lumpSum: null,
        monthlyOverpaymentAfterFix: 0,
        rateAfterFix: 4,
        rateAtTarget: null,
        lumpSumEffect: "reduceTerm",
        houseValue: { mode: "growth", annualPercent: 0 },
        targetLtvPercent: null,
        ...overrides,
    };
}

/** A fixed "today". Facts without a drawdown date ignore it. */
export const TODAY = new Date(2026, 11, 4);
