#!/usr/bin/env bun

/**
 * Turn a scenario file into a mortgage strategy report.
 *
 *   bun run scenario scenarios/my-house.local.json
 *   bun run scenario scenarios/my-house.local.json --out report.md
 *
 * Scenario files carry real personal financial data - see scenarios/README.md
 * for how they are kept out of version control.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import {
    amortise,
    balanceAtMonth,
    findLtvCrossingMonth,
    ltvPercent,
    type OverpaymentAllowance,
    requiredLumpSumForLtv,
    solveMonthlyOverpaymentForLtv,
} from "@/lib/mortgage/overpayment-strategy";
import {
    assessCashBuffer,
    calculateCashToClose,
    calculateClosingCosts,
    calculateContingencyExposure,
    findMaxAffordablePrice,
} from "@/lib/mortgage/purchase-costs";
import {
    calculateAffordabilityHeadroom,
    calculateOwnershipCost,
    projectRunningCosts,
    summariseByCategory,
    totalMonthlyRunningCosts,
} from "@/lib/mortgage/running-costs";
import {
    analyseSwitch,
    assessProductRobustness,
    buildRateSegments,
    calculateGreenUpgradePayback,
    calculateProductCost,
    type ProductLike,
} from "@/lib/mortgage/strategy";
import {
    type ProductScenario,
    type Scenario,
    ScenarioSchema,
} from "@/lib/schemas/scenario";
import { euro, euroRange, months, percent, table } from "./format";

const REPORTS_DIR = join(import.meta.dir, "../../scenarios/reports");
const LTV_TARGET_YEARS = [3, 5, 7];

interface PriceCase {
    label: string;
    price: number;
    loan: number;
    ltv: number;
    deposit: number;
    /** True when the borrowing cap, not the LTV limit, sets the loan. */
    capped: boolean;
}

function toProductLike(product: ProductScenario): ProductLike {
    return {
        id: product.id,
        lender: product.lender,
        name: product.name,
        rate: product.rate,
        followOnRate: product.followOnRate,
        fixedTermYears: product.fixedTermYears,
        overpaymentAllowance: product.overpaymentAllowance as
            | OverpaymentAllowance
            | undefined,
    };
}

function buildPriceCases(scenario: Scenario): PriceCase[] {
    const { maxLtvPercent, borrowingCap } = scenario.borrowing;
    const prices = [
        { label: "Current offer", price: scenario.property.purchasePrice },
        ...scenario.property.priceScenarios,
    ];

    return prices.map(({ label, price }) => {
        const byLtv = (price * maxLtvPercent) / 100;
        const loan = Math.min(byLtv, borrowingCap);

        return {
            label,
            price,
            loan,
            ltv: (loan / price) * 100,
            deposit: price - loan,
            capped: loan < byLtv - 0.5,
        };
    });
}

/** The product the rest of the report treats as the base case. */
function pickBaseProduct(scenario: Scenario): ProductScenario | undefined {
    return scenario.products.find((p) => p.available) ?? scenario.products[0];
}

function sectionCostOfBorrowing(
    scenario: Scenario,
    priceCases: PriceCase[],
): string {
    const lines: string[] = ["## 1. Cost of borrowing", ""];

    for (const priceCase of priceCases) {
        lines.push(
            `### ${priceCase.label} — ${euro(priceCase.price)}`,
            "",
            `Loan ${euro(priceCase.loan)} · LTV ${percent(priceCase.ltv, 1)} · deposit ${euro(priceCase.deposit)}${
                priceCase.capped ? " · **borrowing cap binds**" : ""
            }`,
            "",
        );

        for (const termYears of scenario.borrowing.termYearsOptions) {
            const termMonths = termYears * 12;
            const rows = scenario.products.map((product) => {
                const cost = calculateProductCost({
                    product: toProductLike(product),
                    loanAmount: priceCase.loan,
                    termMonths,
                });

                return [
                    `${product.lender} ${product.name}${product.available ? "" : " *(unavailable)*"}`,
                    percent(product.rate),
                    euro(cost.initialMonthlyPayment),
                    euro(cost.followOnMonthlyPayment),
                    euro(cost.totalRepayable),
                    percent(cost.costOfCreditPercent, 0),
                ];
            });

            rows.sort((a, b) => {
                const parse = (value: string) =>
                    Number(value.replace(/[^0-9.]/g, "")) || 0;
                return parse(a[4]) - parse(b[4]);
            });

            lines.push(
                `#### ${termYears}-year term`,
                "",
                table(
                    [
                        "Product",
                        "Rate",
                        "Monthly",
                        "After refix",
                        "Total repayable",
                        "Cost of credit",
                    ],
                    rows,
                ),
                "",
            );
        }
    }

    return lines.join("\n");
}

function sectionFixLength(scenario: Scenario, baseCase: PriceCase): string {
    const termMonths = scenario.borrowing.termYearsOptions[0] * 12;
    const shocks = scenario.assumptions.refixRateShocks;

    const rows = scenario.products
        .filter((p) => p.available && (p.fixedTermYears ?? 0) > 0)
        .map((product) => {
            const robustness = assessProductRobustness({
                product: toProductLike(product),
                loanAmount: baseCase.loan,
                termMonths,
                refixShocks: shocks,
            });

            return {
                robustness,
                row: [
                    `${product.lender} ${product.name}`,
                    `${product.fixedTermYears}y`,
                    percent(product.rate),
                    euro(robustness.initialMonthlyPayment),
                    ...robustness.byShock.map((s) => euro(s.totalRepayable)),
                    euro(robustness.expectedTotalRepayable),
                    euro(robustness.rateExposure),
                ],
            };
        })
        .sort(
            (a, b) =>
                a.robustness.expectedTotalRepayable -
                b.robustness.expectedTotalRepayable,
        );

    const best = rows[0]?.robustness;

    return [
        "## 2. Fix length under rate shocks",
        "",
        `Loan ${euro(baseCase.loan)} over ${scenario.borrowing.termYearsOptions[0]} years. ` +
            "Each shock column adds that many percentage points to the follow-on rate at refix.",
        "",
        table(
            [
                "Product",
                "Fix",
                "Rate",
                "Monthly",
                ...shocks.map((s) => `+${s}%`),
                "Expected",
                "Rate exposure",
            ],
            rows.map((r) => r.row),
        ),
        "",
        best
            ? `**Lowest expected cost:** ${best.lender} ${best.name} at ${euro(best.expectedTotalRepayable)}, ` +
              `with ${euro(best.rateExposure)} between the best and worst rate scenario.`
            : "_No available fixed-rate products to compare._",
        "",
        "Rate exposure is the spread between the cheapest and dearest shock. A longer fix " +
            "narrows it and costs more up front; that trade-off is the whole decision.",
        "",
        "**Read the expected column with care.** Each shock is applied to the follow-on " +
            "rate for the entire remaining term, so a long fix is credited with dodging a " +
            "rate rise that, in reality, would likely unwind long before the term ends. " +
            "That structurally favours the longest fix on the table. The column is useful " +
            "for ranking products at equal fix length, and for sizing rate exposure — not " +
            "as a verdict on how long to fix.",
        "",
    ].join("\n");
}

function sectionOverpaymentToTargetLtv(
    scenario: Scenario,
    baseCase: PriceCase,
    baseProduct: ProductScenario,
): string {
    const termMonths = scenario.borrowing.termYearsOptions[0] * 12;
    const segments = buildRateSegments(toProductLike(baseProduct), termMonths);
    const targetLtv = scenario.borrowing.switchingLtvPercent;
    const allowance = baseProduct.overpaymentAllowance as
        | OverpaymentAllowance
        | undefined;
    const budget = scenario.cash.monthlySavingCapacityHigh;

    const rows: string[][] = [];

    for (const valuation of scenario.property.valuations) {
        for (const year of LTV_TARGET_YEARS) {
            const result = solveMonthlyOverpaymentForLtv({
                principal: baseCase.loan,
                termMonths,
                segments,
                allowance,
                valuation,
                targetLtvPercent: targetLtv,
                byMonth: year * 12,
            });

            const required = result.monthlyOverpayment;
            const flags: string[] = [];

            if (!result.reachable) flags.push("unreachable");
            if (result.exceedsAllowance) flags.push("breaks allowance");
            if (required !== undefined && required > budget) {
                flags.push("over saving capacity");
            }

            rows.push([
                euro(valuation),
                `Year ${year}`,
                percent(result.baselineLtvPercent, 1),
                required === undefined ? "—" : euro(required),
                required === undefined
                    ? "—"
                    : euro(result.totalOverpaidByTarget),
                flags.length ? `⚠ ${flags.join(", ")}` : "✓ feasible",
            ]);
        }
    }

    // What it takes with no overpayments at all, per valuation.
    const noOverpayment = amortise({
        principal: baseCase.loan,
        termMonths,
        segments,
    });

    const crossingRows = scenario.property.valuations.map((valuation) => {
        const crossing = findLtvCrossingMonth(
            noOverpayment,
            valuation,
            targetLtv,
        );
        return [
            euro(valuation),
            percent(ltvPercent(baseCase.loan, valuation), 1),
            crossing === undefined ? "never" : months(crossing),
            euro(requiredLumpSumForLtv(baseCase.loan, valuation, targetLtv)),
        ];
    });

    const allowanceNote =
        allowance?.type === "flat"
            ? `${euro(allowance.amount)} per year (${euro(allowance.amount / 12)}/month)`
            : allowance?.type === "percentOfBalance"
              ? `${allowance.percent}% of balance per year`
              : "unlimited";

    return [
        `## 3. Reaching ${targetLtv}% LTV`,
        "",
        `Base product: **${baseProduct.lender} ${baseProduct.name}** at ${percent(baseProduct.rate)}. ` +
            `Loan ${euro(baseCase.loan)} over ${scenario.borrowing.termYearsOptions[0]} years. ` +
            `Fee-free overpayment allowance: **${allowanceNote}**. ` +
            `Saving capacity: up to ${euro(budget)}/month.`,
        "",
        "### Doing nothing",
        "",
        table(
            [
                "Valuation",
                "LTV at drawdown",
                `Reaches ${targetLtv}%`,
                "Lump sum to get there now",
            ],
            crossingRows,
        ),
        "",
        "### Monthly overpayment required",
        "",
        table(
            [
                "Valuation",
                "By",
                "LTV without overpaying",
                "Monthly overpayment",
                "Total overpaid",
                "Verdict",
            ],
            rows,
        ),
        "",
        "The allowance column matters more than it looks: overpaying beyond it on a fixed " +
            "rate attracts a breakage charge, so a plan that needs more than the allowance " +
            "is really a plan to break the fix.",
        "",
    ].join("\n");
}

function sectionBufferFirstVsOverpayFirst(
    scenario: Scenario,
    baseCase: PriceCase,
    baseProduct: ProductScenario,
): string {
    const termMonths = scenario.borrowing.termYearsOptions[0] * 12;
    const segments = buildRateSegments(toProductLike(baseProduct), termMonths);
    const allowance = baseProduct.overpaymentAllowance as
        | OverpaymentAllowance
        | undefined;
    const monthly = scenario.cash.monthlySavingCapacityLow;

    const strategies = [
        { label: "Overpay from month 1", startMonth: 1 },
        { label: "Hold cash 12 months, then overpay", startMonth: 13 },
        { label: "Hold cash 24 months, then overpay", startMonth: 25 },
    ];

    const baseline = amortise({
        principal: baseCase.loan,
        termMonths,
        segments,
    });

    // Overpaying immediately is the yardstick: cash "held back" by a delayed
    // strategy is what this one would have put into the mortgage by then, which
    // is not the same as the budget once an allowance caps it.
    const immediate = amortise({
        principal: baseCase.loan,
        termMonths,
        segments,
        monthlyOverpayment: monthly,
        allowance,
    });

    const rows = strategies.map(({ label, startMonth }) => {
        const result = amortise({
            principal: baseCase.loan,
            termMonths,
            segments,
            monthlyOverpayment: monthly,
            overpaymentStartMonth: startMonth,
            allowance,
        });

        const cashHeld = immediate.months
            .filter((m) => m.month < startMonth)
            .reduce((sum, m) => sum + m.overpayment, 0);

        return [
            label,
            euro(cashHeld),
            euro(balanceAtMonth(result, 60)),
            euro(baseline.totalInterest - result.totalInterest),
            months(result.monthsSaved),
        ];
    });

    // The allowance may cap the overpayment well below what the budget allows,
    // which changes what this section is really comparing.
    const appliedInYearOne = immediate.months
        .slice(0, 12)
        .reduce((sum, m) => sum + m.overpayment, 0);
    const requestedInYearOne = monthly * 12;
    const capped = appliedInYearOne < requestedInYearOne - 1;

    // Cost of delay, measured against overpaying immediately.
    const delayed = amortise({
        principal: baseCase.loan,
        termMonths,
        segments,
        monthlyOverpayment: monthly,
        overpaymentStartMonth: 25,
        allowance,
    });
    const costOfWaiting =
        baseline.totalInterest -
        immediate.totalInterest -
        (baseline.totalInterest - delayed.totalInterest);

    return [
        "## 4. Buffer first or overpay first",
        "",
        `Overpaying ${euro(monthly)}/month, the low end of saving capacity, against the same loan.`,
        "",
        capped
            ? `**The fee-free allowance caps this.** Of the ${euro(requestedInYearOne)} ` +
              `available to overpay in year one, only ${euro(appliedInYearOne)} ` +
              `(${euro(appliedInYearOne / 12)}/month) goes in without a breakage charge. ` +
              `The rest — ${euro(requestedInYearOne - appliedInYearOne)} a year — has nowhere ` +
              "to go on this product, so the real choice is not whether to overpay but where " +
              "to put the surplus.\n"
            : "",
        table(
            [
                "Strategy",
                "Cash held back",
                "Balance at year 5",
                "Interest saved",
                "Term cut",
            ],
            rows,
        ),
        "",
        `Waiting two years costs **${euro(costOfWaiting)}** in lost interest saving. ` +
            "Weigh that against what it buys: cash on hand when the survey lands, when the " +
            "septic tank fails, or when a fixed-term contract does not get renewed. " +
            "Overpayments are one-way — you cannot call them back.",
        "",
    ].join("\n");
}

function sectionGreenUpgrade(
    scenario: Scenario,
    baseCase: PriceCase,
    baseProduct: ProductScenario,
): string {
    if (!scenario.greenUpgrade) return "";

    const upgrade = scenario.greenUpgrade;
    const termMonths = scenario.borrowing.termYearsOptions[0] * 12;
    const segments = buildRateSegments(toProductLike(baseProduct), termMonths);
    const refixMonth = (baseProduct.fixedTermYears ?? 0) * 12 || 60;

    const schedule = amortise({
        principal: baseCase.loan,
        termMonths,
        segments,
    });
    const balanceAtRefix = balanceAtMonth(schedule, refixMonth);
    const standardRate = baseProduct.followOnRate ?? baseProduct.rate;

    const payback = calculateGreenUpgradePayback({
        balanceAtRefix,
        remainingMonths: termMonths - refixMonth,
        standardRate,
        rateReduction: upgrade.rateReduction,
        netCost: upgrade.netCost,
        monthlyEnergySaving: upgrade.monthlyEnergySaving,
    });

    const mortgageOnly = calculateGreenUpgradePayback({
        balanceAtRefix,
        remainingMonths: termMonths - refixMonth,
        standardRate,
        rateReduction: upgrade.rateReduction,
        netCost: upgrade.netCost,
    });

    return [
        "## 5. BER upgrade payback",
        "",
        `Works cost ${euro(upgrade.netCost)} net of ${euro(upgrade.grantsAvailable)} in grants, ` +
            `and cut the rate by ${percent(upgrade.rateReduction)} at refix ` +
            `(balance ${euro(balanceAtRefix)} at month ${refixMonth}).`,
        "",
        table(
            [
                "Counting",
                "Monthly saving",
                "Payback",
                "Net saving over remaining term",
            ],
            [
                [
                    "Mortgage rate only",
                    euro(mortgageOnly.totalMonthlySaving),
                    months(mortgageOnly.paybackMonths),
                    euro(mortgageOnly.netSavingOverTerm),
                ],
                [
                    "Rate and energy bills",
                    euro(payback.totalMonthlySaving),
                    months(payback.paybackMonths),
                    euro(payback.netSavingOverTerm),
                ],
            ],
        ),
        "",
        `The rate cut alone is worth ${euro(payback.monthlyMortgageSaving)}/month; ` +
            `the energy saving is assumed at ${euro(payback.monthlyEnergySaving)}/month. ` +
            "On a poorly rated house the energy saving usually carries the case, so treat " +
            "that figure as the one to verify with a BER assessor rather than an afterthought.",
        "",
    ].join("\n");
}

function sectionSwitchValue(
    scenario: Scenario,
    baseCase: PriceCase,
    baseProduct: ProductScenario,
): string {
    const targetRate = scenario.assumptions.switchTargetRate;
    if (targetRate === undefined) return "";

    const termMonths = scenario.borrowing.termYearsOptions[0] * 12;
    const segments = buildRateSegments(toProductLike(baseProduct), termMonths);
    const schedule = amortise({
        principal: baseCase.loan,
        termMonths,
        segments,
    });
    const switchingCosts =
        scenario.assumptions.switchingLegalCost +
        scenario.assumptions.switchingValuationCost;

    const rows = LTV_TARGET_YEARS.map((year) => {
        const month = year * 12;
        const balance = balanceAtMonth(schedule, month);
        const result = analyseSwitch({
            balance,
            remainingMonths: termMonths - month,
            currentRate: baseProduct.followOnRate ?? baseProduct.rate,
            newRate: targetRate,
            switchingCosts,
            cashback: scenario.assumptions.switcherCashback,
        });

        return [
            `Year ${year}`,
            euro(balance),
            euro(result.currentMonthlyPayment),
            euro(result.newMonthlyPayment),
            euro(result.monthlySaving),
            months(result.paybackMonths),
            euro(result.netInterestSaving),
        ];
    });

    return [
        "## 6. What switching is worth",
        "",
        `Switching from ${percent(baseProduct.followOnRate ?? baseProduct.rate)} to ` +
            `${percent(targetRate)}, costing ${euro(switchingCosts)} less ` +
            `${euro(scenario.assumptions.switcherCashback)} cashback.`,
        "",
        table(
            [
                "Switch at",
                "Balance",
                "Current payment",
                "New payment",
                "Monthly saving",
                "Payback",
                "Net saving",
            ],
            rows,
        ),
        "",
        "This assumes the LTV target has been met by then. Section 3 says what that takes.",
        "",
    ].join("\n");
}

function sectionRunningCosts(
    scenario: Scenario,
    baseCase: PriceCase,
    baseProduct: ProductScenario,
): string {
    const items = scenario.runningCosts;
    if (items.length === 0) return "";

    const termYears = scenario.borrowing.termYearsOptions[0];
    const termMonths = termYears * 12;
    const monthlyNow = totalMonthlyRunningCosts(items);
    const projection = projectRunningCosts(items, {
        years: termYears,
        defaultInflationRate: scenario.assumptions.runningCostInflation,
    });

    const cost = calculateProductCost({
        product: toProductLike(baseProduct),
        loanAmount: baseCase.loan,
        termMonths,
    });

    // Group the mortgage schedule into years of ownership.
    const mortgageByYear: number[] = [];
    for (const month of cost.schedule.months) {
        const index = Math.floor((month.month - 1) / 12);
        mortgageByYear[index] =
            (mortgageByYear[index] ?? 0) + month.payment + month.overpayment;
    }

    const ownership = calculateOwnershipCost(mortgageByYear, projection);
    const categoryRows = summariseByCategory(items).map((c) => [
        c.category.charAt(0).toUpperCase() + c.category.slice(1),
        euro(c.monthly),
        euro(c.annual),
        percent(c.sharePercent, 0),
    ]);

    const milestones = [1, 5, 10, termYears].filter(
        (year, index, list) =>
            year <= termYears && list.indexOf(year) === index,
    );
    const milestoneRows = milestones.map((year) => {
        const entry = ownership.years[year - 1];
        return [
            `Year ${year}`,
            euro(entry.mortgage / 12),
            euro(entry.running / 12),
            euro(entry.monthlyAverage),
        ];
    });

    const headroom = scenario.cash.netMonthlyIncome
        ? calculateAffordabilityHeadroom(
              scenario.cash.netMonthlyIncome,
              cost.initialMonthlyPayment,
              monthlyNow,
          )
        : undefined;

    const rangeNote = items
        .filter((item) => item.amountHigh !== undefined)
        .map(
            (item) =>
                `${item.label} ${euroRange(
                    item.frequency === "annual"
                        ? item.amount / 12
                        : item.amount,
                    item.frequency === "annual"
                        ? (item.amountHigh as number) / 12
                        : (item.amountHigh as number),
                )}/month`,
        );

    return [
        "## 7. Cost of ownership, not just the mortgage",
        "",
        `Running costs come to **${euro(monthlyNow)}/month** today, rising to ` +
            `${euro(projection.endingMonthly)}/month by year ${termYears} at ` +
            `${percent(scenario.assumptions.runningCostInflation, 1)} inflation.`,
        "",
        table(["Category", "Monthly", "Annual", "Share"], categoryRows),
        "",
        "### True monthly cost over time",
        "",
        table(["", "Mortgage", "Running costs", "Total"], milestoneRows),
        "",
        `Over ${termYears} years: ${euro(ownership.totalMortgage)} in mortgage and ` +
            `**${euro(ownership.totalRunning)} in running costs** — ` +
            `${percent(ownership.runningCostSharePercent, 0)} of the total cost of ownership.`,
        "",
        headroom
            ? `Against ${euro(headroom.netMonthlyIncome)} net monthly income, housing costs take ` +
              `${percent(headroom.housingCostRatioPercent, 1)}, leaving ${euro(headroom.headroom)}. ` +
              (headroom.withinComfortableRatio
                  ? "That is inside the ~35% of net income lenders treat as comfortable."
                  : "**That is above the ~35% of net income lenders treat as comfortable.**")
            : "",
        "",
        rangeNote.length
            ? `Quoted ranges: ${rangeNote.join("; ")}. The report uses the low end.`
            : "",
        "",
        "A fixed mortgage payment does not inflate. Running costs do, and on a poorly " +
            "insulated house energy is the fastest-moving line of the lot.",
        "",
    ].join("\n");
}

function sectionCashAndCeiling(
    scenario: Scenario,
    priceCases: PriceCase[],
): string {
    const works = calculateContingencyExposure(scenario.postPurchaseWorks);
    const lines: string[] = ["## 8. Cash, buffer and the price ceiling", ""];

    const bufferRows = priceCases.map((priceCase) => {
        const closingCosts = calculateClosingCosts(
            priceCase.price,
            scenario.closingCosts,
        );
        const cashToClose = calculateCashToClose({
            purchasePrice: priceCase.price,
            loanAmount: priceCase.loan,
            closingCosts,
        });
        const assessment = assessCashBuffer({
            cashAvailable: scenario.cash.available,
            cashToClose: cashToClose.high,
            postPurchaseWorks: works.planned,
            minimumBuffer: scenario.cash.minimumBuffer,
            monthlySaving: scenario.cash.monthlySavingCapacityLow,
        });

        return [
            `${priceCase.label} (${euro(priceCase.price)})`,
            euro(priceCase.deposit),
            euroRange(closingCosts.low, closingCosts.high),
            euro(assessment.remaining),
            assessment.passes
                ? `✓ ${euro(assessment.surplus)} over buffer`
                : `⚠ ${euro(-assessment.surplus)} short (${assessment.monthsToRestore} months to save back)`,
        ];
    });

    lines.push(
        table(
            [
                "Price",
                "Deposit",
                "Closing costs",
                "Cash left after planned works",
                `Against ${euro(scenario.cash.minimumBuffer)} buffer`,
            ],
            bufferRows,
        ),
        "",
    );

    const worksRows = scenario.postPurchaseWorks.map((item) => [
        item.label,
        euroRange(item.amount, item.amountHigh ?? item.amount),
        percent((item.likelihood ?? 1) * 100, 0),
    ]);

    lines.push(
        "### Post-purchase works",
        "",
        table(["Item", "Cost", "Likelihood"], worksRows),
        "",
        `Planned spend ${euro(works.planned)} · probability-weighted ${euro(works.expected)} · ` +
            `everything at its worst ${euro(works.worstCase)}.`,
        "",
        "**The worst case exceeds the buffer on its own.** Post-purchase works are the " +
            "risk that decides this purchase, not the interest rate.",
        "",
    );

    const fixedClosing = scenario.closingCosts.reduce(
        (sum, item) => sum + (item.amountHigh ?? item.amount),
        0,
    );

    const ceiling = findMaxAffordablePrice({
        cashAvailable: scenario.cash.available,
        minimumBuffer: scenario.cash.minimumBuffer,
        borrowingCap: scenario.borrowing.borrowingCap,
        maxLtvPercent: scenario.borrowing.maxLtvPercent,
        fixedClosingCosts: fixedClosing,
        postPurchaseWorks: works.planned,
    });

    const ceilingWorstCase = findMaxAffordablePrice({
        cashAvailable: scenario.cash.available,
        minimumBuffer: scenario.cash.minimumBuffer,
        borrowingCap: scenario.borrowing.borrowingCap,
        maxLtvPercent: scenario.borrowing.maxLtvPercent,
        fixedClosingCosts: fixedClosing,
        postPurchaseWorks: works.worstCase,
    });

    const worstCaseViable =
        ceilingWorstCase.maxPrice >=
        Math.min(...priceCases.map((p) => p.price)) * 0.5;

    lines.push(
        "### Highest price that still works",
        "",
        table(
            [
                "Works assumption",
                "Max price",
                "Loan",
                "Deposit",
                "Buffer left",
                "What gives first",
            ],
            [
                [
                    `Planned only (${euro(works.planned)})`,
                    euro(ceiling.maxPrice),
                    euro(ceiling.loanAtMaxPrice),
                    euro(ceiling.depositAtMaxPrice),
                    euro(ceiling.bufferAtMaxPrice),
                    ceiling.bindingConstraint,
                ],
                [
                    `Worst case (${euro(works.worstCase)})`,
                    euro(ceilingWorstCase.maxPrice),
                    euro(ceilingWorstCase.loanAtMaxPrice),
                    euro(ceilingWorstCase.depositAtMaxPrice),
                    euro(ceilingWorstCase.bufferAtMaxPrice),
                    ceilingWorstCase.bindingConstraint,
                ],
            ],
        ),
        "",
        worstCaseViable
            ? ""
            : "The worst-case row is not a price to aim at — it says that if every " +
                  "contingency lands, **no purchase at anything like this price keeps the " +
                  "buffer intact**. That is a reason to close out the survey and septic tank " +
                  "questions before signing, not a reason to shop cheaper.",
        "",
    );

    return lines.join("\n");
}

function sectionOpenQuestions(scenario: Scenario): string {
    if (scenario.openQuestions.length === 0) return "";

    return [
        "## Open questions",
        "",
        "Every number above rests on these. Closing them out is worth more than any " +
            "further modelling.",
        "",
        ...scenario.openQuestions.map((q) => `- ${q}`),
        "",
    ].join("\n");
}

function buildReport(scenario: Scenario): string {
    const priceCases = buildPriceCases(scenario);
    const baseCase = priceCases[0];
    const baseProduct = pickBaseProduct(scenario);

    if (!baseProduct) {
        throw new Error("Scenario has no products to analyse.");
    }

    const header = [
        `# ${scenario.label}`,
        "",
        `Generated ${new Date().toISOString().slice(0, 10)} from scenario data as of ${scenario.asOf}.`,
        "",
        "> Personal financial data. Not for version control — see `scenarios/README.md`.",
        "",
        `**${scenario.property.label}** · ${euro(scenario.property.purchasePrice)}` +
            (scenario.property.floorAreaSqm
                ? ` · ${scenario.property.floorAreaSqm} m²`
                : "") +
            (scenario.property.ber ? ` · BER ${scenario.property.ber}` : ""),
        "",
        "---",
        "",
    ].join("\n");

    return [
        header,
        sectionCostOfBorrowing(scenario, priceCases),
        sectionFixLength(scenario, baseCase),
        sectionOverpaymentToTargetLtv(scenario, baseCase, baseProduct),
        sectionBufferFirstVsOverpayFirst(scenario, baseCase, baseProduct),
        sectionGreenUpgrade(scenario, baseCase, baseProduct),
        sectionSwitchValue(scenario, baseCase, baseProduct),
        sectionRunningCosts(scenario, baseCase, baseProduct),
        sectionCashAndCeiling(scenario, priceCases),
        sectionOpenQuestions(scenario),
    ]
        .filter(Boolean)
        .join("\n");
}

async function main(): Promise<void> {
    const [path, ...rest] = process.argv.slice(2);

    if (!path) {
        console.error(
            "Usage: bun run scenario <scenario.local.json> [--out <file.md>]",
        );
        process.exit(1);
    }

    const outFlag = rest.indexOf("--out");
    const raw = await readFile(path, "utf-8");
    const parsed = ScenarioSchema.safeParse(JSON.parse(raw));

    if (!parsed.success) {
        console.error(`Invalid scenario file: ${path}\n`);
        for (const issue of parsed.error.issues) {
            console.error(
                `  ${issue.path.join(".") || "(root)"}: ${issue.message}`,
            );
        }
        process.exit(1);
    }

    const report = buildReport(parsed.data);

    await mkdir(REPORTS_DIR, { recursive: true });
    const outPath =
        outFlag >= 0 && rest[outFlag + 1]
            ? (rest[outFlag + 1] as string)
            : join(
                  REPORTS_DIR,
                  `${basename(path).replace(/\.local\.json$|\.json$/, "")}-${new Date()
                      .toISOString()
                      .slice(0, 10)}.md`,
              );

    await writeFile(outPath, report, "utf-8");
    console.log(`Report written to ${outPath}`);
}

main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
});
