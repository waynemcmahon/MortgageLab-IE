import { describe, expect, it } from "vitest";
import {
    projectEquity,
    projectPropertyValue,
    projectTradeUpPosition,
} from "@/lib/mortgage/equity";
import {
    amortise,
    type RateSegment,
} from "@/lib/mortgage/overpayment-strategy";

const TERM = 33 * 12;
const flat: RateSegment[] = [{ rate: 3.2, months: 0 }];

const schedule = amortise({
    principal: 297_000,
    termMonths: TERM,
    segments: flat,
});

describe("projectPropertyValue", () => {
    it("leaves the value unchanged at zero growth", () => {
        expect(projectPropertyValue(330_000, 0, 5)).toBe(330_000);
    });

    it("compounds growth annually", () => {
        expect(projectPropertyValue(330_000, 2, 5)).toBeCloseTo(
            330_000 * 1.02 ** 5,
            6,
        );
    });

    it("handles a falling market", () => {
        expect(projectPropertyValue(330_000, -3, 5)).toBeLessThan(330_000);
    });
});

describe("projectEquity", () => {
    it("builds equity from the balance falling alone at zero growth", () => {
        const [point] = projectEquity({
            propertyValue: 330_000,
            annualGrowthPercent: 0,
            schedule,
            atYears: [5],
        });

        expect(point.propertyValue).toBe(330_000);
        expect(point.balance).toBeLessThan(297_000);
        expect(point.equity).toBeGreaterThan(33_000);
    });

    it("builds equity faster in a rising market", () => {
        const flatMarket = projectEquity({
            propertyValue: 330_000,
            annualGrowthPercent: 0,
            schedule,
            atYears: [5],
        })[0];
        const risingMarket = projectEquity({
            propertyValue: 330_000,
            annualGrowthPercent: 4,
            schedule,
            atYears: [5],
        })[0];

        expect(risingMarket.equity).toBeGreaterThan(flatMarket.equity);
        expect(risingMarket.ltvPercent).toBeLessThan(flatMarket.ltvPercent);
    });

    it("reports equity share and LTV as complements", () => {
        const [point] = projectEquity({
            propertyValue: 330_000,
            annualGrowthPercent: 2,
            schedule,
            atYears: [5],
        });

        expect(point.equitySharePercent + point.ltvPercent).toBeCloseTo(100, 6);
    });

    it("returns one point per requested year", () => {
        const points = projectEquity({
            propertyValue: 330_000,
            annualGrowthPercent: 2,
            schedule,
            atYears: [1, 5, 10],
        });

        expect(points.map((p) => p.year)).toEqual([1, 5, 10]);
    });

    it("grows equity monotonically over time", () => {
        const points = projectEquity({
            propertyValue: 330_000,
            annualGrowthPercent: 2,
            schedule,
            atYears: [1, 5, 10],
        });
        const equities = points.map((p) => p.equity);

        expect(equities).toEqual([...equities].sort((a, b) => a - b));
    });
});

describe("projectTradeUpPosition", () => {
    const base = {
        propertyValue: 330_000,
        annualGrowthPercent: 2,
        schedule,
        atYears: [5],
        sellingCostPercent: 2,
        nextPurchaseLtvPercent: 90,
    };

    it("takes selling costs off the gross equity", () => {
        const [position] = projectTradeUpPosition(base);

        expect(position.netProceeds).toBeLessThan(position.equity);
        expect(position.equity - position.netProceeds).toBeCloseTo(
            (position.propertyValue * 2) / 100,
            6,
        );
    });

    it("stretches the deposit by the next purchase LTV", () => {
        const [position] = projectTradeUpPosition(base);

        // A 90% LTV means the deposit is 10% of the next price.
        expect(position.nextPurchasePower).toBeCloseTo(
            position.netProceeds / 0.1,
            6,
        );
        expect(position.nextPurchaseLimitedBy).toBe("deposit");
    });

    it("caps the next purchase at what the lender will advance", () => {
        const [position] = projectTradeUpPosition({
            ...base,
            maxBorrowing: 330_000,
        });

        expect(position.nextPurchasePower).toBeCloseTo(
            position.netProceeds + 330_000,
            6,
        );
        expect(position.nextPurchaseLimitedBy).toBe("borrowing");
    });

    it("leaves the deposit binding only while it is genuinely thin", () => {
        // At 90% LTV a deposit stretches tenfold, so it stops being the
        // constraint once net proceeds pass maxBorrowing / 9 - here €36,667.
        const [early] = projectTradeUpPosition({
            ...base,
            annualGrowthPercent: 0,
            atYears: [1],
            maxBorrowing: 330_000,
        });
        const [later] = projectTradeUpPosition({
            ...base,
            atYears: [5],
            maxBorrowing: 330_000,
        });

        expect(early.netProceeds).toBeLessThan(330_000 / 9);
        expect(early.nextPurchaseLimitedBy).toBe("deposit");
        expect(later.nextPurchaseLimitedBy).toBe("borrowing");
    });

    it("funds a smaller purchase when more deposit is required", () => {
        const [atNinety] = projectTradeUpPosition(base);
        const [atEighty] = projectTradeUpPosition({
            ...base,
            nextPurchaseLtvPercent: 80,
        });

        expect(atEighty.nextPurchasePower).toBeLessThan(
            atNinety.nextPurchasePower,
        );
    });

    it("never reports negative purchasing power in a crash", () => {
        const [position] = projectTradeUpPosition({
            ...base,
            annualGrowthPercent: -15,
            atYears: [1],
        });

        expect(position.netProceeds).toBeLessThan(0);
        expect(position.nextPurchasePower).toBe(0);
    });

    it("reports no purchasing power with no deposit, cap or not", () => {
        const [position] = projectTradeUpPosition({
            ...base,
            annualGrowthPercent: -15,
            atYears: [1],
            maxBorrowing: 330_000,
        });

        // A lender that advances 90% still needs the other 10% from somewhere,
        // so a wiped-out deposit buys nothing however large the cap.
        expect(position.nextPurchasePower).toBe(0);
        expect(position.nextPurchaseLimitedBy).toBe("deposit");
    });

    it("adds accumulated savings to the deposit", () => {
        const [without] = projectTradeUpPosition(base);
        const [with_] = projectTradeUpPosition({
            ...base,
            monthlySaving: 2000,
        });

        // Five years at €2,000 a month.
        expect(with_.savings).toBe(120_000);
        expect(without.savings).toBe(0);
        expect(with_.depositAvailable).toBeCloseTo(
            without.depositAvailable + 120_000,
            6,
        );
    });

    it("lifts the reachable purchase price with savings", () => {
        const [without] = projectTradeUpPosition({
            ...base,
            maxBorrowing: 330_000,
        });
        const [with_] = projectTradeUpPosition({
            ...base,
            maxBorrowing: 330_000,
            monthlySaving: 2000,
        });

        expect(with_.nextPurchasePower).toBeGreaterThan(
            without.nextPurchasePower,
        );
    });

    it("lets savings rescue a deposit wiped out by a crash", () => {
        const [position] = projectTradeUpPosition({
            ...base,
            annualGrowthPercent: -15,
            atYears: [1],
            monthlySaving: 2000,
        });

        expect(position.netProceeds).toBeLessThan(0);
        // €24,000 saved, less the negative equity.
        expect(position.depositAvailable).toBeGreaterThan(0);
        expect(position.nextPurchasePower).toBeGreaterThan(0);
    });

    it("carries the growth assumption through for labelling", () => {
        const [position] = projectTradeUpPosition(base);

        expect(position.annualGrowthPercent).toBe(2);
    });
});
