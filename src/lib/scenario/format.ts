/** Formatting helpers for the scenario report. */

const EURO = new Intl.NumberFormat("en-IE", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
});

const EURO_PRECISE = new Intl.NumberFormat("en-IE", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
});

export function euro(amount: number | undefined): string {
    if (amount === undefined || !Number.isFinite(amount)) return "—";
    return EURO.format(amount);
}

export function euroPrecise(amount: number | undefined): string {
    if (amount === undefined || !Number.isFinite(amount)) return "—";
    return EURO_PRECISE.format(amount);
}

/** A low-high range, collapsed to a single figure when both ends match. */
export function euroRange(low: number, high: number): string {
    return low === high ? euro(low) : `${euro(low)}–${euro(high)}`;
}

export function percent(value: number | undefined, digits = 2): string {
    if (value === undefined || !Number.isFinite(value)) return "—";
    return `${value.toFixed(digits)}%`;
}

/** Months as "4y 3m", or "—" when undefined. */
export function months(value: number | undefined): string {
    if (value === undefined || !Number.isFinite(value)) return "—";
    const years = Math.floor(value / 12);
    const remainder = Math.round(value % 12);
    if (years === 0) return `${remainder}m`;
    if (remainder === 0) return `${years}y`;
    return `${years}y ${remainder}m`;
}

/** Render a markdown table from a header row and body rows. */
export function table(headers: string[], rows: string[][]): string {
    const separator = headers.map(() => "---");
    return [headers, separator, ...rows]
        .map((row) => `| ${row.join(" | ")} |`)
        .join("\n");
}
