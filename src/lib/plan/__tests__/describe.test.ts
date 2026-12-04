import { describe, expect, it } from "vitest";
import { formatDuration } from "../dates";
import {
    balanceChartPoints,
    describeLtvTarget,
    describePlanSteps,
} from "../describe";
import { simulatePlan } from "../simulate";
import { makeFacts, nothingSettings, TODAY } from "./fixtures";

describe("formatDuration", () => {
    it.each([
        [0, "0 months"],
        [1, "1 month"],
        [5, "5 months"],
        [12, "1 year"],
        [24, "2 years"],
        [46, "3 years 10 months"],
        [13, "1 year 1 month"],
    ])("%d months is %s", (months, text) => {
        expect(formatDuration(months)).toBe(text);
    });
});

describe("describePlanSteps", () => {
    const facts = makeFacts({ drawdown: { year: 2026, month: 12 } });

    it("says a plan with nothing in it pays the schedule", () => {
        const settings = nothingSettings();
        expect(
            describePlanSteps(
                facts,
                settings,
                simulatePlan(facts, settings, TODAY),
            ),
        ).toEqual(["Pay the scheduled repayments and nothing more."]);
    });

    it("walks through saving, the lump sum and overpaying after", () => {
        const settings = nothingSettings({
            reserve: 10_000,
            monthlySaving: 500,
            lumpSum: 30_000,
            monthlyOverpaymentAfterFix: 200,
        });
        const steps = describePlanSteps(
            facts,
            settings,
            simulatePlan(facts, settings, TODAY),
        );

        expect(steps).toEqual([
            "Save €500 a month for the 4 years left on the fix (€24,000).",
            "Pay €30,000 in when the fix ends in December 2030, keeping €4,000.",
            "Then overpay €200 a month, at 4.00%.",
        ]);
    });

    it("says what the allowance turned away", () => {
        const capped = makeFacts({
            allowance: { type: "flat", amount: 1_200 },
        });
        const settings = nothingSettings({ monthlyOverpaymentDuringFix: 200 });
        const [step] = describePlanSteps(
            capped,
            settings,
            simulatePlan(capped, settings, TODAY),
        );

        expect(step).toBe(
            "Overpay €200 a month during the fix; the fee-free allowance lets in €4,800 of the €9,600, and the rest is kept for the lump sum.",
        );
    });

    it("pays the lump sum now once the fix has ended", () => {
        const ended = makeFacts({ drawdown: { year: 2019, month: 1 } });
        const settings = nothingSettings({ reserve: 5_000 });
        expect(
            describePlanSteps(
                ended,
                settings,
                simulatePlan(ended, settings, TODAY),
            ),
        ).toEqual(["Pay €5,000 in now."]);
    });
});

describe("describeLtvTarget", () => {
    const facts = makeFacts();

    it("says nothing without a target", () => {
        expect(
            describeLtvTarget(simulatePlan(facts, nothingSettings(), TODAY)),
        ).toBeUndefined();
    });

    it("describes a target met without a lump sum", () => {
        expect(
            describeLtvTarget(
                simulatePlan(
                    facts,
                    nothingSettings({ targetLtvPercent: 90 }),
                    TODAY,
                ),
            ),
        ).toMatchObject({
            reached: true,
            text: expect.stringMatching(/^Below 90%/),
        });
    });

    it("describes a target the lump sum reaches", () => {
        expect(
            describeLtvTarget(
                simulatePlan(
                    facts,
                    nothingSettings({ targetLtvPercent: 70, reserve: 30_000 }),
                    TODAY,
                ),
            ),
        ).toMatchObject({
            reached: true,
            text: expect.stringMatching(/^Reaches 70%/),
        });
    });

    it("describes a shortfall and what would close it", () => {
        const result = describeLtvTarget(
            simulatePlan(
                facts,
                nothingSettings({ targetLtvPercent: 70 }),
                TODAY,
            ),
        );
        expect(result?.reached).toBe(false);
        expect(result?.text).toMatch(
            /^Short of 70% by €[\d,]+ \([\d.]+% after the lump sum\); saving €[\d,]+ a month more would close it\.$/,
        );
    });
});

describe("balanceChartPoints", () => {
    it("labels points by calendar year with a drawdown date", () => {
        const facts = makeFacts({ drawdown: { year: 2026, month: 12 } });
        const { points, refixLabel } = balanceChartPoints(
            facts,
            simulatePlan(facts, nothingSettings(), TODAY),
        );

        expect(points[0].label).toBe("2026");
        expect(points[4].label).toBe("2030");
        expect(refixLabel).toBe("2030");
    });

    it("labels points by year of the mortgage without one", () => {
        const facts = makeFacts();
        const { points, refixLabel } = balanceChartPoints(
            facts,
            simulatePlan(facts, nothingSettings(), TODAY),
        );

        expect(points[1].label).toBe("Year 1");
        expect(refixLabel).toBe("Year 4");
    });

    it("marks no refix on a variable loan with nothing paid in", () => {
        const facts = makeFacts({ fixedMonths: 0 });
        expect(
            balanceChartPoints(
                facts,
                simulatePlan(facts, nothingSettings(), TODAY),
            ).refixLabel,
        ).toBeUndefined();
    });
});
