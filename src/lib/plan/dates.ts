/**
 * Calendar months for the plan: a mortgage month is counted from the month
 * the loan was drawn down, so month N is N calendar months after it.
 */

import { LOCALE } from "@/lib/constants/site";

export interface YearMonth {
    year: number;
    /** 1-12. */
    month: number;
}

/** Parse `YYYY-MM`, or `undefined` when it is not one. */
export function parseYearMonth(
    text: string | undefined,
): YearMonth | undefined {
    const match = text?.match(/^(\d{4})-(\d{2})$/);
    if (!match) return undefined;
    const month = Number(match[2]);
    if (month < 1 || month > 12) return undefined;
    return { year: Number(match[1]), month };
}

const toIndex = ({ year, month }: YearMonth) => year * 12 + (month - 1);

const fromIndex = (index: number): YearMonth => ({
    year: Math.floor(index / 12),
    month: (index % 12) + 1,
});

export function addMonths(date: YearMonth, months: number): YearMonth {
    return fromIndex(toIndex(date) + months);
}

/** Whole calendar months from `from` to `to`; negative when `to` is earlier. */
export function monthsBetween(from: YearMonth, to: YearMonth): number {
    return toIndex(to) - toIndex(from);
}

/** The calendar month a `Date` falls in, in local time. */
export function yearMonthOf(date: Date): YearMonth {
    return { year: date.getFullYear(), month: date.getMonth() + 1 };
}

/** "December 2030". */
export function formatYearMonth(date: YearMonth): string {
    return new Date(date.year, date.month - 1, 1).toLocaleDateString(LOCALE, {
        month: "long",
        year: "numeric",
    });
}

/** "Dec 2030". */
export function formatYearMonthShort(date: YearMonth): string {
    return new Date(date.year, date.month - 1, 1).toLocaleDateString(LOCALE, {
        month: "short",
        year: "numeric",
    });
}

/** "3 years 10 months", "1 year", "5 months". */
export function formatDuration(months: number): string {
    const whole = Math.max(0, Math.round(months));
    const years = Math.floor(whole / 12);
    const rest = whole % 12;
    const part = (n: number, unit: string) =>
        `${n} ${unit}${n === 1 ? "" : "s"}`;
    if (years === 0) return part(rest, "month");
    if (rest === 0) return part(years, "year");
    return `${part(years, "year")} ${part(rest, "month")}`;
}
