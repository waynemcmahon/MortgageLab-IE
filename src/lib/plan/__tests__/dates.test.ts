import { describe, expect, it } from "vitest";
import {
    addMonths,
    formatYearMonth,
    formatYearMonthShort,
    monthsBetween,
    parseYearMonth,
    yearMonthOf,
} from "../dates";

describe("parseYearMonth", () => {
    it("parses YYYY-MM", () => {
        expect(parseYearMonth("2026-12")).toEqual({ year: 2026, month: 12 });
        expect(parseYearMonth("2027-01")).toEqual({ year: 2027, month: 1 });
    });

    it.each([
        undefined,
        "",
        "2026-13",
        "2026-00",
        "2026-1",
        "2026/12",
        "Dec 2026",
    ])("rejects %o", (text) => {
        expect(parseYearMonth(text)).toBeUndefined();
    });
});

describe("month arithmetic", () => {
    it("adds months across year ends", () => {
        expect(addMonths({ year: 2026, month: 12 }, 1)).toEqual({
            year: 2027,
            month: 1,
        });
        expect(addMonths({ year: 2026, month: 12 }, 48)).toEqual({
            year: 2030,
            month: 12,
        });
        expect(addMonths({ year: 2026, month: 1 }, -1)).toEqual({
            year: 2025,
            month: 12,
        });
    });

    it("counts the months between two dates", () => {
        expect(
            monthsBetween({ year: 2026, month: 12 }, { year: 2027, month: 2 }),
        ).toBe(2);
        expect(
            monthsBetween({ year: 2027, month: 2 }, { year: 2026, month: 12 }),
        ).toBe(-2);
    });

    it("reads the month of a Date in local time", () => {
        expect(yearMonthOf(new Date(2026, 11, 31, 23, 59))).toEqual({
            year: 2026,
            month: 12,
        });
    });
});

describe("formatting", () => {
    it("writes the month in full", () => {
        expect(formatYearMonth({ year: 2030, month: 12 })).toBe(
            "December 2030",
        );
    });

    it("writes the month short", () => {
        expect(formatYearMonthShort({ year: 2030, month: 3 })).toBe("Mar 2030");
    });
});
