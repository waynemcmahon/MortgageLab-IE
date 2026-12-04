/**
 * Build a mortgage strategy report, as markdown, from a scenario.
 *
 * Pure: no file or network access, so it runs the same in the CLI
 * (`bun run scenario`) and in the browser (the /scenario page). Scenarios
 * carry real personal financial data - see scenarios/README.md.
 */

import { calculateMonthlyPayment } from "@/lib/mortgage/calculations";
import { projectTradeUpPosition } from "@/lib/mortgage/equity";
import {
    assessIncomeScenarios,
    type HouseholdSplit,
    splitHouseholdCosts,
} from "@/lib/mortgage/household-split";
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
    compareDepositStrategies,
    compareLumpSumTiming,
    compareOverpaymentEffects,
    compareOverpaymentLadder,
    compareOverpaymentVsInvesting,
    compareOverpaymentVsPension,
} from "@/lib/mortgage/payoff-options";
import {
    assessCashBuffer,
    calculateCashToClose,
    calculateClosingCosts,
    calculateContingencyExposure,
    calculateReserve,
    calculateValuationShortfall,
    findMaxAffordablePrice,
} from "@/lib/mortgage/purchase-costs";
import {
    breakevenDepositRate,
    calculateHoldingCost,
    compareLumpSumsAtMonth,
    compareReserveUses,
    netOneOffIncome,
    type ReserveUse,
} from "@/lib/mortgage/reserve";
import {
    calculateAffordabilityHeadroom,
    calculateOwnershipCost,
    projectRunningCosts,
    summariseByCategory,
    totalMonthlyRunningCosts,
} from "@/lib/mortgage/running-costs";
import {
    averageOutgoing,
    projectCombinedOutgoings,
    summariseSimpleLoan,
    summariseUpgradeCost,
    type UpgradePhaseCost,
} from "@/lib/mortgage/secondary-loan";
import {
    allowanceEndMonthFor,
    analyseSwitch,
    assessProductRobustness,
    buildRateSegments,
    calculateGreenUpgradePayback,
    calculateProductCost,
    type ProductLike,
} from "@/lib/mortgage/strategy";
import type { ProductScenario, Scenario } from "@/lib/schemas/scenario";
import { euro, euroPrecise, euroRange, months, percent, table } from "./format";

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

/** The last month the base product's overpayment allowance binds. */
function fixEnd(product: ProductScenario): number | undefined {
    return allowanceEndMonthFor(toProductLike(product));
}

function buildPriceCases(scenario: Scenario): PriceCase[] {
    const { maxLtvPercent, plannedLtvPercent, borrowingCap } =
        scenario.borrowing;
    const ltv = plannedLtvPercent ?? maxLtvPercent;
    const prices = [
        { label: "Current offer", price: scenario.property.purchasePrice },
        ...scenario.property.priceScenarios,
    ];

    return prices.map(({ label, price }) => {
        const byLtv = scenario.borrowing.loanAmount ?? (price * ltv) / 100;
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
    // One contracted product is described by the loan-as-offered section.
    if (scenario.property.contracted) return "";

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
    // Nothing to choose between once a product is contracted, or with one fix.
    const fixedProducts = scenario.products.filter(
        (p) => p.available && (p.fixedTermYears ?? 0) > 0,
    );
    if (scenario.property.contracted || fixedProducts.length < 2) return "";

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
    if (targetLtv === null) return "";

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
                allowanceEndMonth: fixEnd(baseProduct),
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

    const allowanceNote = describeAllowance(allowance);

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
    // With a reserve to place, the reserve section answers this directly.
    if (scenario.property.contracted && scenario.payoff.reserve) return "";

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
        allowanceEndMonth: fixEnd(baseProduct),
    });

    const rows = strategies.map(({ label, startMonth }) => {
        const result = amortise({
            principal: baseCase.loan,
            termMonths,
            segments,
            monthlyOverpayment: monthly,
            overpaymentStartMonth: startMonth,
            allowance,
            allowanceEndMonth: fixEnd(baseProduct),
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
        allowanceEndMonth: fixEnd(baseProduct),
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

    // Once a fix is contracted the switch that matters is the one at its end.
    const switchYears =
        scenario.property.contracted && (baseProduct.fixedTermYears ?? 0) > 0
            ? [baseProduct.fixedTermYears as number]
            : LTV_TARGET_YEARS;

    const rows = switchYears.map((year) => {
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
        scenario.borrowing.switchingLtvPercent === null
            ? ""
            : "This assumes the LTV target has been met by then. The section on reaching it says what that takes.",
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
        ...(items.some((item) => item.confirmed)
            ? [
                  table(
                      ["Item", "Monthly", "Basis"],
                      items.map((item) => [
                          item.label,
                          euroPrecise(
                              item.frequency === "annual"
                                  ? item.amount / 12
                                  : item.amount,
                          ),
                          item.confirmed ? "Confirmed" : "**Estimate**",
                      ]),
                  ),
                  "",
              ]
            : []),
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
    // A contracted purchase has no price left to choose; the reserve section
    // carries the cash position instead.
    if (scenario.property.contracted) return "";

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

function sectionOverpaymentLadder(
    scenario: Scenario,
    baseCase: PriceCase,
    baseProduct: ProductScenario,
): string {
    const amounts = scenario.payoff.overpaymentLadder;
    if (amounts.length === 0) return "";

    const termMonths = scenario.borrowing.termYearsOptions[0] * 12;
    const allowance = baseProduct.overpaymentAllowance as
        | OverpaymentAllowance
        | undefined;

    const loans = [
        { label: `Loan ${euro(baseCase.loan)}`, principal: baseCase.loan },
        ...scenario.payoff.depositStrategies.map((strategy) => ({
            label: `${strategy.ltvPercent}% LTV — ${euro(
                Math.min(
                    (baseCase.price * strategy.ltvPercent) / 100,
                    scenario.borrowing.borrowingCap,
                ),
            )}`,
            principal: Math.min(
                (baseCase.price * strategy.ltvPercent) / 100,
                scenario.borrowing.borrowingCap,
            ),
        })),
    ];

    // Dedupe by principal: deposit strategies often repeat the base loan.
    const unique = loans.filter(
        (loan, index) =>
            loans.findIndex(
                (l) => Math.abs(l.principal - loan.principal) < 1,
            ) === index,
    );

    const shocks = [
        0,
        ...scenario.assumptions.refixRateShocks.filter((s) => s > 0),
    ];
    const lines: string[] = [
        "## §. What an overpayment buys",
        "",
        `Base product: **${baseProduct.lender} ${baseProduct.name}** at ${percent(baseProduct.rate)}. ` +
            `Term ${scenario.borrowing.termYearsOptions[0]} years. Overpayments shorten the term.`,
        "",
    ];

    for (const shock of shocks) {
        const segments = buildRateSegments(
            toProductLike(baseProduct),
            termMonths,
            shock,
        );
        const followOn = (baseProduct.followOnRate ?? baseProduct.rate) + shock;

        lines.push(
            shock === 0
                ? `### Rolling onto ${percent(followOn)} after the fix`
                : `### Rolling onto ${percent(followOn)} after the fix (+${shock}%)`,
            "",
        );

        for (const loan of unique) {
            const ladder = compareOverpaymentLadder(
                {
                    principal: loan.principal,
                    termMonths,
                    segments,
                    allowance,
                    allowanceEndMonth: fixEnd(baseProduct),
                },
                amounts,
            );

            lines.push(
                `**${loan.label}**`,
                "",
                table(
                    [
                        "Extra/month",
                        "Applied",
                        "Years to clear",
                        "Term cut",
                        "Total interest",
                        "Interest saved",
                        "Saved per €1 overpaid",
                    ],
                    ladder.map((outcome) => [
                        outcome.requested === 0 ? "—" : euro(outcome.requested),
                        outcome.cappedByAllowance
                            ? `⚠ ${euro(outcome.applied)}`
                            : outcome.requested === 0
                              ? "—"
                              : euro(outcome.applied),
                        (outcome.payoffMonth / 12).toFixed(1),
                        outcome.monthsSaved === 0
                            ? "—"
                            : months(outcome.monthsSaved),
                        euro(outcome.totalInterest),
                        outcome.interestSaved === 0
                            ? "—"
                            : euro(outcome.interestSaved),
                        outcome.requested === 0 || outcome.totalOverpaid === 0
                            ? "—"
                            : `€${(
                                  outcome.interestSaved / outcome.totalOverpaid
                              ).toFixed(2)}`,
                    ]),
                ),
                "",
            );
        }
    }

    const fixedYears = baseProduct.fixedTermYears ?? 0;

    if (allowance && allowance.type !== "unlimited" && fixedYears > 0) {
        lines.push(
            `⚠ marks an amount the fee-free allowance (${describeAllowance(allowance)}) ` +
                `holds back during the ${fixedYears}-year fix; the full amount applies once ` +
                "the fix ends, and the totals reflect that.",
            "",
        );
    }

    lines.push(
        "The last column is the one to watch: each extra euro of overpayment " +
            "cancels interest over a shorter remaining term, so the return per euro " +
            "falls as the overpayment rises. The first €100 a month is the best value " +
            "on the table.",
        "",
        "Note too that the rate environment changes how much overpaying is worth, " +
            "not just how much the loan costs: the dearer the rollover, the more each " +
            "euro of overpayment saves. Overpaying is a hedge against rate rises as " +
            "well as a way of finishing early.",
        "",
        fixedYears > 0
            ? `These figures carry ${percent(baseProduct.rate)} for ${fixedYears} years and then ` +
                  "the rollover rate for the remaining term. A model that holds the fixed " +
                  "rate for the whole term understates the cost substantially — the fix " +
                  `covers ${fixedYears} of ${scenario.borrowing.termYearsOptions[0]} years, ` +
                  "so most of this loan is priced at a rate nobody has quoted yet."
            : "",
        "",
    );

    return lines.join("\n");
}

function sectionDepositStrategies(
    scenario: Scenario,
    baseCase: PriceCase,
    baseProduct: ProductScenario,
): string {
    const strategies = scenario.payoff.depositStrategies;
    if (strategies.length === 0) return "";

    const termMonths = scenario.borrowing.termYearsOptions[0] * 12;
    const segments = buildRateSegments(toProductLike(baseProduct), termMonths);
    const closingCosts = calculateClosingCosts(
        baseCase.price,
        scenario.closingCosts,
    );

    const outcomes = compareDepositStrategies({
        purchasePrice: baseCase.price,
        borrowingCap: scenario.borrowing.borrowingCap,
        termMonths,
        segments,
        allowance: baseProduct.overpaymentAllowance as
            | OverpaymentAllowance
            | undefined,
        allowanceEndMonth: fixEnd(baseProduct),
        cashAvailable: scenario.cash.available,
        closingCosts: closingCosts.high,
        minimumBuffer: scenario.cash.minimumBuffer,
        monthlySaving: scenario.cash.monthlySavingCapacityLow,
        strategies,
    });

    const best = outcomes.find((o) => o.interestVsBest === 0);
    const biggestDeposit = [...outcomes].sort(
        (a, b) => b.deposit - a.deposit,
    )[0];

    return [
        "## §. Deposit size: borrow less, or keep the cash",
        "",
        `At ${euro(baseCase.price)}, with ${euro(scenario.cash.available)} cash and ` +
            `${euro(closingCosts.high)} of closing costs. Lump-sum buffers credit ` +
            `${euro(scenario.cash.monthlySavingCapacityLow)}/month saved in the meantime.`,
        "",
        table(
            [
                "Strategy",
                "Loan",
                "Deposit",
                "Buffer at closing",
                "Buffer when lump sum lands",
                "Monthly",
                "Total interest",
                "vs best",
            ],
            outcomes.map((outcome) => [
                outcome.label,
                euro(outcome.loan),
                euro(outcome.deposit),
                euro(outcome.bufferAfterClosing),
                outcome.bufferAtLumpSum === undefined
                    ? "—"
                    : outcome.bufferAtLumpSum >= scenario.cash.minimumBuffer
                      ? euro(outcome.bufferAtLumpSum)
                      : `⚠ ${euro(outcome.bufferAtLumpSum)}`,
                euro(outcome.monthlyPayment),
                euro(outcome.totalInterest),
                outcome.interestVsBest === 0
                    ? "—"
                    : `+${euro(outcome.interestVsBest)}`,
            ]),
        ),
        "",
        best
            ? `**Cheapest: ${best.label}** at ${euro(best.totalInterest)} in interest.`
            : "",
        "",
        best && biggestDeposit && best.id !== biggestDeposit.id
            ? "Note what is happening here. Borrowing more sets a **higher scheduled " +
              `payment** (${euro(best.monthlyPayment)} against ${euro(biggestDeposit.monthlyPayment)}). ` +
              "Pay the retained cash in later as a lump sum and the balance drops to " +
              "where the bigger deposit would have put it — but the higher payment " +
              "stays, so from then on you are overpaying by the difference every " +
              "month without deciding to. That is why it ends up cheaper than putting " +
              "the same cash in at the start, and it keeps the money liquid until the " +
              "lump sum goes in."
            : "",
        "",
        `A figure flagged ⚠ is below the ${euro(scenario.cash.minimumBuffer)} minimum. ` +
            "Closing with nothing behind you is a different kind of risk from paying " +
            "more interest: one is a known cost, the other is a forced borrowing at " +
            "credit card rates when the boiler goes.",
        "",
    ]
        .filter((line, index, all) => line !== "" || all[index - 1] !== "")
        .join("\n");
}

function sectionOverpaymentEffect(
    scenario: Scenario,
    baseCase: PriceCase,
    baseProduct: ProductScenario,
): string {
    const amount = scenario.payoff.effectComparisonAmount;
    if (amount === undefined) return "";

    const termMonths = scenario.borrowing.termYearsOptions[0] * 12;
    const segments = buildRateSegments(toProductLike(baseProduct), termMonths);

    const comparison = compareOverpaymentEffects(
        {
            principal: baseCase.loan,
            termMonths,
            segments,
            allowance: baseProduct.overpaymentAllowance as
                | OverpaymentAllowance
                | undefined,
            allowanceEndMonth: fixEnd(baseProduct),
        },
        amount,
    );

    return [
        "## §. Shorten the term or lower the payment",
        "",
        `The same ${euro(amount)}/month overpayment on ${euro(baseCase.loan)}, directed two ways.`,
        "",
        table(
            ["Direction", "Ends", "Final scheduled payment", "Total interest"],
            [
                [
                    "Shorten the term (payment stays)",
                    months(comparison.reduceTerm.payoffMonth),
                    euro(comparison.reduceTerm.finalPayment),
                    euro(comparison.reduceTerm.totalInterest),
                ],
                [
                    "Lower the payment (term stays)",
                    months(comparison.reducePayment.payoffMonth),
                    euro(comparison.reducePayment.finalPayment),
                    euro(comparison.reducePayment.totalInterest),
                ],
            ],
        ),
        "",
        `Shortening the term costs **${euro(comparison.extraInterestFromReducingPayment)} less** ` +
            "in interest. Lowering the payment instead buys " +
            `${euro(comparison.reducePayment.paymentReduction)} a month of headroom by the end.`,
        "",
        "Default to shortening the term. You can always stop overpaying if income " +
            "tightens, which gets you the same headroom back without having " +
            "permanently bought it. Lowering the payment is the right call only if " +
            "you need the monthly figure down on paper — for a stress test, or to " +
            "qualify for something else.",
        "",
    ].join("\n");
}

function sectionLumpSumTiming(
    scenario: Scenario,
    baseCase: PriceCase,
    baseProduct: ProductScenario,
): string {
    const lumpSum = scenario.payoff.lumpSum;
    if (!lumpSum) return "";

    const termMonths = scenario.borrowing.termYearsOptions[0] * 12;
    const segments = buildRateSegments(toProductLike(baseProduct), termMonths);

    const outcomes = compareLumpSumTiming(
        {
            principal: baseCase.loan,
            termMonths,
            segments,
            allowance: baseProduct.overpaymentAllowance as
                | OverpaymentAllowance
                | undefined,
            allowanceEndMonth: fixEnd(baseProduct),
        },
        lumpSum.amount,
        lumpSum.atYears,
    );

    const last = outcomes.at(-1);
    const first = outcomes[0];

    return [
        "## §. Lump sum timing",
        "",
        `${euro(lumpSum.amount)} paid at different points, against ${euro(baseCase.loan)}.`,
        "",
        table(
            [
                "Paid in",
                "Applied",
                "Interest saved",
                "Term cut",
                "Cost of waiting",
            ],
            outcomes.map((outcome) => [
                `Year ${outcome.atYear}`,
                outcome.applied < outcome.amount
                    ? `⚠ ${euro(outcome.applied)}`
                    : euro(outcome.applied),
                euro(outcome.interestSaved),
                months(outcome.monthsSaved),
                outcome.costOfDelay === 0 ? "—" : euro(outcome.costOfDelay),
            ]),
        ),
        "",
        last && first
            ? `Waiting from year ${first.atYear} to year ${last.atYear} costs ` +
              `**${euro(last.costOfDelay)}** — about ` +
              `${percent((last.costOfDelay / lumpSum.amount) * 100, 0)} of the lump sum itself.`
            : "",
        "",
    ].join("\n");
}

function sectionPensionComparison(
    scenario: Scenario,
    baseProduct: ProductScenario,
): string {
    const pension = scenario.payoff.pension;
    if (!pension) return "";

    const amounts = scenario.payoff.overpaymentLadder.filter((a) => a > 0);
    const testAmounts =
        amounts.length > 0 ? amounts : [scenario.cash.monthlySavingCapacityLow];
    const mortgageRate = baseProduct.followOnRate ?? baseProduct.rate;

    const rows = testAmounts.map((monthlyAmount) => {
        const result = compareOverpaymentVsPension({
            monthlyAmount,
            mortgageRate,
            marginalReliefPercent: pension.marginalReliefPercent,
            expectedPensionReturnPercent: pension.expectedReturnPercent,
            years: pension.years,
            drawdownTaxPercent: pension.drawdownTaxPercent,
        });

        return [
            euro(monthlyAmount),
            euro(result.grossPensionContribution),
            euro(result.mortgageValue),
            euro(result.pensionValueNet),
            result.pensionWins
                ? `Pension by ${euro(result.advantage)}`
                : `Mortgage by ${euro(-result.advantage)}`,
        ];
    });

    const sample = compareOverpaymentVsPension({
        monthlyAmount: testAmounts[0],
        mortgageRate,
        marginalReliefPercent: pension.marginalReliefPercent,
        expectedPensionReturnPercent: pension.expectedReturnPercent,
        years: pension.years,
        drawdownTaxPercent: pension.drawdownTaxPercent,
    });

    return [
        "## §. Overpay the mortgage or top up the pension",
        "",
        `Over ${pension.years} years, at ${percent(mortgageRate)} on the mortgage and ` +
            `${percent(pension.expectedReturnPercent)} in the pension, with ` +
            `${percent(pension.marginalReliefPercent, 0)} income tax relief going in and ` +
            `${percent(pension.drawdownTaxPercent ?? pension.marginalReliefPercent, 0)} tax on ` +
            "the taxable three quarters coming out.",
        "",
        table(
            [
                "Net €/month",
                "Buys in pension",
                "Value of overpaying",
                "Pension, after tax",
                "Ahead",
            ],
            rows,
        ),
        "",
        sample.breakevenReturnPercent !== undefined
            ? `**The pension needs only ${percent(sample.breakevenReturnPercent)} a year to match ` +
              `overpaying at ${percent(mortgageRate)}.** Tax relief does the heavy lifting: ` +
              `€1 of net pay buys €${(1 / (1 - pension.marginalReliefPercent / 100)).toFixed(2)} ` +
              "in the pot, so the pension starts well ahead and only has to avoid losing money."
            : `At ${percent(pension.expectedReturnPercent)} the pension cannot match overpaying.`,
        "",
        "Two things this arithmetic does not capture. Overpaying is **certain** and the " +
            "pension is not — a sequence of bad years early on does real damage. And the " +
            "pension is locked until retirement age, while a shorter mortgage frees up " +
            "cash flow you can actually use. Against that, the relief is large enough " +
            "that on these numbers the pension wins on expectation by a wide margin.",
        "",
        "> Not advice, and the model is deliberately simple: it ignores age-related " +
            "contribution limits, employer matching, the Standard Fund Threshold and " +
            "fund charges. Check the limits for your age band before acting on it.",
        "",
    ].join("\n");
}

function sectionEquityOutlook(
    scenario: Scenario,
    baseCase: PriceCase,
    baseProduct: ProductScenario,
): string {
    const outlook = scenario.equity;
    if (!outlook) return "";

    const termMonths = scenario.borrowing.termYearsOptions[0] * 12;
    const segments = buildRateSegments(toProductLike(baseProduct), termMonths);
    const schedule = amortise({
        principal: baseCase.loan,
        termMonths,
        segments,
    });

    const lines: string[] = [
        "## §. Equity and trading up",
        "",
        `From ${euro(baseCase.price)} with a ${euro(baseCase.loan)} loan, no overpayments. ` +
            `Selling costs ${percent(outlook.sellingCostPercent, 1)}, next purchase at ` +
            `${percent(outlook.nextPurchaseLtvPercent, 0)} LTV` +
            (outlook.monthlySaving > 0
                ? `, saving ${euro(outlook.monthlySaving)}/month alongside.`
                : "."),
        "",
    ];

    for (const growth of outlook.growthRates) {
        const positions = projectTradeUpPosition({
            propertyValue: baseCase.price,
            annualGrowthPercent: growth,
            schedule,
            atYears: outlook.atYears,
            sellingCostPercent: outlook.sellingCostPercent,
            nextPurchaseLtvPercent: outlook.nextPurchaseLtvPercent,
            maxBorrowing: scenario.borrowing.borrowingCap,
            monthlySaving: outlook.monthlySaving,
        });

        lines.push(
            `### ${growth > 0 ? "+" : ""}${growth}% a year`,
            "",
            table(
                [
                    "Year",
                    "Value",
                    "Balance",
                    "Equity",
                    "After selling costs",
                    "Savings",
                    "Deposit available",
                    "Funds a purchase up to",
                    "Limited by",
                ],
                positions.map((position) => [
                    String(position.year),
                    euro(position.propertyValue),
                    euro(position.balance),
                    euro(position.equity),
                    euro(position.netProceeds),
                    euro(position.savings),
                    euro(position.depositAvailable),
                    euro(position.nextPurchasePower),
                    position.nextPurchaseLimitedBy,
                ]),
            ),
            "",
        );
    }

    const horizon = outlook.atYears.at(-1) as number;
    const flat = projectTradeUpPosition({
        propertyValue: baseCase.price,
        annualGrowthPercent: 0,
        schedule,
        atYears: [horizon],
        sellingCostPercent: outlook.sellingCostPercent,
        nextPurchaseLtvPercent: outlook.nextPurchaseLtvPercent,
        maxBorrowing: scenario.borrowing.borrowingCap,
        monthlySaving: outlook.monthlySaving,
    })[0];

    lines.push(
        `At flat prices, year ${horizon} leaves ${euro(flat.netProceeds)} after selling costs — ` +
            "enough to move, but not enough to move far. House price growth, not " +
            "capital repayment, is what makes a trade-up work on this timescale, and " +
            "that is the one input here you have no control over.",
        "",
        `Once "limited by" reads *borrowing*, more equity stops raising the ceiling: ` +
            `the deposit is no longer the constraint, the ${euro(scenario.borrowing.borrowingCap)} ` +
            "borrowing cap is. From that point a trade-up depends on income, not on " +
            "the house going up in value.",
        "",
    );

    if (outlook.targetPrice !== undefined) {
        const target = outlook.targetPrice;

        const reach = outlook.growthRates.map((growth) => {
            const positions = projectTradeUpPosition({
                propertyValue: baseCase.price,
                annualGrowthPercent: growth,
                schedule,
                atYears: outlook.atYears,
                sellingCostPercent: outlook.sellingCostPercent,
                nextPurchaseLtvPercent: outlook.nextPurchaseLtvPercent,
                maxBorrowing: scenario.borrowing.borrowingCap,
                monthlySaving: outlook.monthlySaving,
            });

            return [
                `${growth > 0 ? "+" : ""}${growth}% a year`,
                ...positions.map((position) =>
                    position.nextPurchasePower >= target
                        ? `\u2713 ${euro(position.nextPurchasePower)}`
                        : `\u26a0 ${euro(position.nextPurchasePower)}`,
                ),
            ];
        });

        lines.push(
            `### Against a ${euro(target)} trade-up`,
            "",
            table(
                ["Growth", ...outlook.atYears.map((year) => `Year ${year}`)],
                reach,
            ),
            "",
            `\u2713 reaches the target, \u26a0 falls short. Where it falls short it is the ${euro(scenario.borrowing.borrowingCap)} borrowing cap doing it, not the deposit \u2014 which means a trade-up turns on assessable income, the one lever here that is not the property market's to decide.`,
            "",
            outlook.monthlySaving > 0
                ? `**One caveat that matters.** The savings column assumes ${euro(outlook.monthlySaving)} a month goes into cash and stays there. That is the same money the overpayment sections put into the mortgage and the pension section puts into a pension. These are three uses of one budget, not three things you can do at once \u2014 and holding it as cash is the weakest of the three on expectation, because it earns deposit rates against a mortgage costing more. It wins only on flexibility, which is exactly what a trade-up needs.`
                : "",
            "",
        );
    }

    return lines.join("\n");
}

function sectionRateReview(
    scenario: Scenario,
    baseCase: PriceCase,
    baseProduct: ProductScenario,
): string {
    const rates = scenario.assumptions.refixRates;
    if (rates.length === 0) return "";

    const termMonths = scenario.borrowing.termYearsOptions[0] * 12;
    const fixedMonths = (baseProduct.fixedTermYears ?? 0) * 12;
    if (fixedMonths <= 0 || fixedMonths >= termMonths) return "";

    const reviewYear = fixedMonths / 12;
    const baseline = amortise({
        principal: baseCase.loan,
        termMonths,
        segments: [{ rate: baseProduct.rate, months: 0 }],
    });
    const balanceAtReview = balanceAtMonth(baseline, fixedMonths);
    const cheapest = Math.min(...rates);

    const rows = rates.map((rate) => {
        const schedule = amortise({
            principal: baseCase.loan,
            termMonths,
            segments: [
                { rate: baseProduct.rate, months: fixedMonths },
                { rate, months: 0 },
            ],
        });
        const afterReview = schedule.months.find(
            (m) => m.month === fixedMonths + 1,
        );
        const cheapestSchedule = amortise({
            principal: baseCase.loan,
            termMonths,
            segments: [
                { rate: baseProduct.rate, months: fixedMonths },
                { rate: cheapest, months: 0 },
            ],
        });

        return [
            percent(rate),
            euro(afterReview?.payment),
            euro(
                (afterReview?.payment ?? 0) -
                    (schedule.months[0]?.payment ?? 0),
            ),
            euro(schedule.totalInterest),
            rate === cheapest
                ? "—"
                : `+${euro(schedule.totalInterest - cheapestSchedule.totalInterest)}`,
        ];
    });

    return [
        "## §. Rate review at year " + reviewYear,
        "",
        `${percent(baseProduct.rate)} holds for ${reviewYear} years, leaving ` +
            `**${euro(balanceAtReview)}** outstanding. These are the options for the ` +
            `remaining ${scenario.borrowing.termYearsOptions[0] - reviewYear} years.`,
        "",
        table(
            [
                "Rate from year " + (reviewYear + 1),
                "Monthly",
                "Change",
                "Total interest",
                `vs ${percent(cheapest)}`,
            ],
            rows,
        ),
        "",
        `The spread across these is ${euro(
            Math.max(
                ...rates.map(
                    (rate) =>
                        amortise({
                            principal: baseCase.loan,
                            termMonths,
                            segments: [
                                { rate: baseProduct.rate, months: fixedMonths },
                                { rate, months: 0 },
                            ],
                        }).totalInterest,
                ),
            ) -
                Math.min(
                    ...rates.map(
                        (rate) =>
                            amortise({
                                principal: baseCase.loan,
                                termMonths,
                                segments: [
                                    {
                                        rate: baseProduct.rate,
                                        months: fixedMonths,
                                    },
                                    { rate, months: 0 },
                                ],
                            }).totalInterest,
                    ),
                ),
        )} — far more than any upgrade or overpayment decision in this report. ` +
            `Whatever else happens, put a reminder in for mid-${reviewYear === 4 ? "2030" : "the review year"} ` +
            "to shop the rate rather than roll onto whatever is offered.",
        "",
    ].join("\n");
}

function sectionSteppedCapacity(
    scenario: Scenario,
    baseCase: PriceCase,
    baseProduct: ProductScenario,
): string {
    const stepped = scenario.payoff.steppedOverpayment;
    if (!stepped) return "";

    const termMonths = scenario.borrowing.termYearsOptions[0] * 12;
    const segments = buildRateSegments(toProductLike(baseProduct), termMonths);
    const allowance = baseProduct.overpaymentAllowance as
        | OverpaymentAllowance
        | undefined;

    const base = amortise({ principal: baseCase.loan, termMonths, segments });
    const first = stepped.steps.reduce(
        (earliest, step) =>
            step.fromMonth < earliest.fromMonth ? step : earliest,
        stepped.steps[0],
    );

    const flat = amortise({
        principal: baseCase.loan,
        termMonths,
        segments,
        allowance,
        allowanceEndMonth: fixEnd(baseProduct),
        monthlyOverpayment: first.monthlyAmount,
    });
    const withStep = amortise({
        principal: baseCase.loan,
        termMonths,
        segments,
        allowance,
        allowanceEndMonth: fixEnd(baseProduct),
        overpaymentSchedule: stepped.steps,
    });

    const stepRows = [...stepped.steps]
        .sort((a, b) => a.fromMonth - b.fromMonth)
        .map((step) => [
            `Month ${step.fromMonth}`,
            months(step.fromMonth - 1) === "0m"
                ? "from the start"
                : `after ${months(step.fromMonth - 1)}`,
            euro(step.monthlyAmount),
        ]);

    return [
        "## §. If overpayment capacity steps up",
        "",
        `**${stepped.label}**`,
        "",
        table(["From", "That is", "Monthly overpayment"], stepRows),
        "",
        table(
            ["Plan", "Clears in", "Total interest", "Interest saved"],
            [
                [
                    "No overpayment",
                    months(base.payoffMonth),
                    euro(base.totalInterest),
                    "—",
                ],
                [
                    `${euro(first.monthlyAmount)}/month throughout`,
                    months(flat.payoffMonth),
                    euro(flat.totalInterest),
                    euro(base.totalInterest - flat.totalInterest),
                ],
                [
                    "Stepping up as above",
                    months(withStep.payoffMonth),
                    euro(withStep.totalInterest),
                    euro(base.totalInterest - withStep.totalInterest),
                ],
            ],
        ),
        "",
        "Stepping up brings the payoff forward by " +
            `**${months(flat.payoffMonth - withStep.payoffMonth)}** against holding the ` +
            "opening amount, and saves a further " +
            `${euro(flat.totalInterest - withStep.totalInterest)}.`,
        "",
        allowance?.type === "percentOfBalance"
            ? `The ${allowance.percent}%-of-balance allowance is generous enough that none of ` +
              "this is constrained by it — worth confirming, because a flat-euro " +
              "allowance would cap the stepped plan hard."
            : "",
        "",
        "Treat the step as a plan, not a windfall. A second income that arrives " +
            "and is immediately absorbed by spending does none of this; the saving " +
            "only happens if the standing order goes up the month the income does.",
        "",
    ]
        .filter((line, index, all) => line !== "" || all[index - 1] !== "")
        .join("\n");
}

function sectionEnergyUpgrade(
    scenario: Scenario,
    baseCase: PriceCase,
    baseProduct: ProductScenario,
): string {
    const upgrade = scenario.greenUpgrade;
    if (!upgrade || (upgrade.phases.length === 0 && !upgrade.loan)) return "";

    const termMonths = scenario.borrowing.termYearsOptions[0] * 12;
    const segments = buildRateSegments(toProductLike(baseProduct), termMonths);
    const schedule = amortise({
        principal: baseCase.loan,
        termMonths,
        segments,
    });

    const lines: string[] = ["## §. The energy upgrade and what it funds", ""];

    if (upgrade.phases.length > 0) {
        const cost = summariseUpgradeCost(
            upgrade.phases.map((phase) => ({
                id: phase.id,
                label: phase.label,
                costLow: phase.costLow,
                costHigh: phase.costHigh,
                grant: phase.grant,
            })),
        );

        lines.push(
            table(
                ["Phase", "When", "Cost", "Grant", "Net cost"],
                cost.phases.map((phase, index) => [
                    phase.label,
                    upgrade.phases[index].when ?? "—",
                    euroRange(phase.grossLow, phase.grossHigh),
                    euro(phase.grant),
                    euroRange(phase.netLow, phase.netHigh),
                ]),
            ),
            "",
            `Gross ${euroRange(cost.grossLow, cost.grossHigh)} · grants ${euro(cost.totalGrants)} · ` +
                `**net ${euroRange(cost.netLow, cost.netHigh)}**.`,
            "",
        );

        // Group by timing: the plan is phased, so the funding need is too.
        const groups = new Map<string, UpgradePhaseCost[]>();
        cost.phases.forEach((phase, index) => {
            const when = upgrade.phases[index].when ?? "Unscheduled";
            groups.set(when, [...(groups.get(when) ?? []), phase]);
        });

        const groupRows = [...groups.entries()].map(([when, phases]) => {
            const sum = (pick: (p: UpgradePhaseCost) => number) =>
                phases.reduce((total, phase) => total + pick(phase), 0);

            return [
                when,
                euroRange(
                    sum((p) => p.grossLow),
                    sum((p) => p.grossHigh),
                ),
                euro(sum((p) => p.grant)),
                euroRange(
                    sum((p) => p.netLow),
                    sum((p) => p.netHigh),
                ),
            ];
        });

        const biggestGroup = Math.max(
            ...[...groups.values()].map((phases) =>
                phases.reduce((total, phase) => total + phase.grossHigh, 0),
            ),
        );

        lines.push(
            "Grants are refunded **after** the works, so each phase has to be funded " +
                "gross and the grant comes back later. The plan is phased, so that need " +
                "arrives in instalments rather than all at once:",
            "",
            table(
                ["When", "Gross to fund", "Grant back", "Net cost"],
                groupRows,
            ),
            "",
            `The largest single call is **${euro(biggestGroup)}** gross. That is the figure to ` +
                "have available, not the " +
                `${euro(cost.grossHigh)} total and not the ${euro(cost.netHigh)} net.`,
            "",
        );
    }

    if (upgrade.loan) {
        const loanSummary = summariseSimpleLoan({
            label: upgrade.loan.label,
            principal: upgrade.loan.amount,
            annualRate: upgrade.loan.ratePercent,
            termMonths: Math.round(upgrade.loan.termYears * 12),
            startMonth: upgrade.loan.startMonth,
        });

        const insurance = scenario.runningCosts
            .filter(
                (item) =>
                    item.category === "insurance" ||
                    item.category === "protection",
            )
            .reduce(
                (sum, item) =>
                    sum +
                    (item.frequency === "annual"
                        ? item.amount / 12
                        : item.amount),
                0,
            );

        const outgoings = projectCombinedOutgoings({
            months: Math.min(termMonths, loanSummary.endMonth + 24),
            mortgagePaymentForMonth: (month) =>
                schedule.months.find((m) => m.month === month)?.payment ?? 0,
            secondaryLoans: [
                {
                    label: loanSummary.label,
                    principal: loanSummary.principal,
                    annualRate: loanSummary.annualRate,
                    termMonths: loanSummary.termMonths,
                    startMonth: loanSummary.startMonth,
                },
            ],
            fixedMonthlyCosts: insurance > 0 ? { Insurance: insurance } : {},
        });

        const loanYears = Math.ceil(loanSummary.termMonths / 12);
        const yearRows = Array.from(
            { length: loanYears + 1 },
            (_, index) => index + 1,
        ).map((year) => [
            `Year ${year}`,
            euro(averageOutgoing(outgoings, (year - 1) * 12 + 1, year * 12)),
        ]);

        lines.push(
            `### ${loanSummary.label}: ${euro(loanSummary.principal)} at ${percent(loanSummary.annualRate)} over ${loanSummary.termMonths / 12} years`,
            "",
            `${euro(loanSummary.monthlyPayment)}/month, ${euro(loanSummary.totalInterest)} of interest in total. ` +
                `At ${percent(loanSummary.annualRate)} it is cheaper money than the mortgage at ` +
                `${percent(baseProduct.rate)}, so funding the works this way rather than from ` +
                "savings leaves the deposit intact.",
            "",
            table(["", "Average monthly outgoing"], yearRows),
            "",
            ...outgoings.steps.map(
                (step) =>
                    `Month ${step.month}: ${euro(step.previousTotal)} → ${euro(step.newTotal)} ` +
                    `(${step.change < 0 ? "−" : "+"}${euro(Math.abs(step.change))}, ${step.reason}).`,
            ),
            "",
            "**The step down is the opportunity.** When the loan finishes you are already " +
                `used to paying ${euro(outgoings.peakTotal)} a month. Redirecting that ` +
                `${euro(loanSummary.monthlyPayment)} into the mortgage instead of absorbing it ` +
                "is the single easiest overpayment decision you will get — it costs nothing " +
                "you are not already paying.",
            "",
        );
    }

    return lines.join("\n");
}

function sectionValuationShortfall(
    scenario: Scenario,
    baseCase: PriceCase,
): string {
    const valuations = scenario.property.valuations;
    // Only worth a section while a valuation below the price is still possible.
    if (!valuations.some((valuation) => valuation < baseCase.price)) return "";

    const results = calculateValuationShortfall({
        purchasePrice: baseCase.price,
        requestedLoan: baseCase.loan,
        maxLtvPercent: scenario.borrowing.maxLtvPercent,
        valuations: [...valuations].sort((a, b) => b - a),
        plannedDepositCash: baseCase.deposit,
    });

    const safeFloor = baseCase.loan / (scenario.borrowing.maxLtvPercent / 100);
    const worst = results.at(-1);

    return [
        "## §. If the valuation comes in low",
        "",
        `The lender advances ${percent(scenario.borrowing.maxLtvPercent, 0)} of the **lower** of ` +
            `price and valuation. Borrowing ${euro(baseCase.loan)} against a ` +
            `${euro(baseCase.price)} price means a valuation above ` +
            `**${euro(safeFloor)}** changes nothing.`,
        "",
        table(
            [
                "Valuation",
                "Lender will advance",
                "Deposit required",
                "Extra cash needed",
            ],
            results.map((result) => [
                euro(result.valuation),
                euro(result.maxLoan),
                euro(result.depositRequired),
                result.shortfall === 0
                    ? "✓ none"
                    : `⚠ ${euro(result.shortfall)}`,
            ]),
        ),
        "",
        "This is what the large deposit buys: it absorbs a valuation down to " +
            `${euro(safeFloor)} without a euro of extra cash. At 10% down the same ` +
            "valuation risk would land immediately and in full.",
        "",
        worst && worst.shortfall > 0
            ? `The exposure is capped and known: at ${euro(worst.valuation)} you would need ` +
              `${euro(worst.shortfall)} more. Worth agreeing with the family in advance who ` +
              "covers that, rather than discovering it a week before closing."
            : "",
        "",
    ]
        .filter((line, index, all) => line !== "" || all[index - 1] !== "")
        .join("\n");
}

function describeAllowance(
    allowance: OverpaymentAllowance | undefined,
): string {
    if (!allowance) return "not specified";

    switch (allowance.type) {
        case "flat":
            return allowance.amount === 0
                ? "none"
                : `${euro(allowance.amount)} per year (${euro(allowance.amount / 12)}/month)`;
        case "percentOfBalance":
            return `${allowance.percent}% of balance per year`;
        case "percentOfPayment":
            return (
                `${allowance.percent}% of the monthly repayment` +
                (allowance.minMonthly
                    ? ` or ${euro(allowance.minMonthly)}, whichever is greater`
                    : "")
            );
        case "unlimited":
            return "unlimited";
    }
}

function sectionLoanAsOffered(
    scenario: Scenario,
    baseCase: PriceCase,
    baseProduct: ProductScenario,
): string {
    const years = scenario.payoff.balanceAtYears;
    if (years.length === 0) return "";

    const termYears = scenario.borrowing.termYearsOptions[0];
    const termMonths = termYears * 12;
    const fixedYears = baseProduct.fixedTermYears ?? 0;
    const followOn = baseProduct.followOnRate ?? baseProduct.rate;
    const segments = buildRateSegments(toProductLike(baseProduct), termMonths);
    const schedule = amortise({
        principal: baseCase.loan,
        termMonths,
        segments,
    });

    const rows = years
        .filter((year) => year <= termYears)
        .map((year) => {
            const upTo = schedule.months.filter((m) => m.month <= year * 12);
            const interest = upTo.reduce((sum, m) => sum + m.interest, 0);
            const balance = balanceAtMonth(schedule, year * 12);

            return [
                `Year ${year}${fixedYears > 0 && year > fixedYears ? " *" : ""}`,
                euro(balance),
                euro(baseCase.loan - balance),
                euro(interest),
                percent(ltvPercent(balance, baseCase.price), 1),
            ];
        });

    const quoted = baseProduct.quotedMonthlyPayment;
    const holdback = scenario.property.holdback;
    const effectivePrice = baseCase.price - (holdback ?? 0);

    return [
        "## §. The loan as offered",
        "",
        `**${euro(baseCase.loan)}** from ${baseProduct.lender} at ${percent(baseProduct.rate)} ` +
            (fixedYears > 0 ? `fixed for ${fixedYears} years, ` : "") +
            `over ${termYears} years (${termMonths} months), against a contract price of ` +
            `${euro(baseCase.price)}: **${percent(baseCase.ltv, 1)} LTV**.`,
        "",
        quoted !== undefined
            ? `Monthly repayment: the model gives **${euroPrecise(schedule.initialPayment)}** ` +
              `against ${euroPrecise(quoted)} on the loan offer` +
              (Math.abs(schedule.initialPayment - quoted) < 0.02
                  ? " — it reproduces the offer to the cent, so the figures below rest on the same arithmetic the bank uses."
                  : ` — a difference of ${euroPrecise(Math.abs(schedule.initialPayment - quoted))}, which needs explaining before the rest is relied on.`)
            : `Monthly repayment: **${euroPrecise(schedule.initialPayment)}**.`,
        "",
        table(
            [
                "End of",
                "Balance",
                "Capital repaid",
                "Interest paid",
                "LTV on contract price",
            ],
            rows,
        ),
        "",
        fixedYears > 0 && years.some((year) => year > fixedYears)
            ? "\\* Past the fix, and so dependent on a rate nobody has quoted. Shown at " +
              `${percent(followOn)}; the rate review section reruns it at the alternatives.`
            : "",
        "",
        fixedYears > 0
            ? `In the ${fixedYears} fixed years you pay ` +
              `${euro(schedule.months.filter((m) => m.month <= fixedYears * 12).reduce((sum, m) => sum + m.interest, 0))} ` +
              `of interest and repay ${euro(baseCase.loan - balanceAtMonth(schedule, fixedYears * 12))} of capital. ` +
              "Early repayments are mostly interest; that is the arithmetic that makes an " +
              "early lump sum worth more than a late one."
            : "",
        "",
        holdback
            ? `The solicitor holds back ${euro(holdback)} at closing and releases it to you, ` +
              `so the effective price is ${euro(effectivePrice)} and the loan is ` +
              `${percent(ltvPercent(baseCase.loan, effectivePrice), 1)} of that.`
            : "",
        "",
    ]
        .filter((line, index, all) => line !== "" || all[index - 1] !== "")
        .join("\n");
}

function sectionReserve(
    scenario: Scenario,
    baseCase: PriceCase,
    baseProduct: ProductScenario,
): string {
    const config = scenario.payoff.reserve;
    if (!config) return "";

    const termYears = scenario.borrowing.termYearsOptions[0];
    const termMonths = termYears * 12;
    const fixedMonths = (baseProduct.fixedTermYears ?? 0) * 12;
    if (fixedMonths <= 0) return "";

    const followOn = baseProduct.followOnRate ?? baseProduct.rate;
    const segments = buildRateSegments(toProductLike(baseProduct), termMonths);
    const loan = { principal: baseCase.loan, termMonths, segments };
    const baseline = amortise(loan);
    const balanceAtReview = balanceAtMonth(baseline, fixedMonths);

    const closingCosts = calculateClosingCosts(
        baseCase.price,
        scenario.closingCosts,
    );
    const position = calculateReserve({
        cashAvailable: scenario.cash.available,
        deposit: baseCase.deposit,
        closingCosts: closingCosts.high,
        releasedAfterClosing: scenario.property.holdback,
        emergencyFund: scenario.cash.emergencyFund,
    });
    const reserve = config.amount ?? position.deployable;

    const lines: string[] = [
        "## §. The reserve: hold it, pay it in, or spend it",
        "",
    ];

    lines.push(
        "### What the reserve is",
        "",
        table(
            ["", "Amount"],
            [
                ["Cash available at closing", euro(scenario.cash.available)],
                ["Own funds toward the price", `−${euro(baseCase.deposit)}`],
                ...closingCosts.lines.map((line) => [
                    line.label,
                    `−${euroRange(line.low, line.high)}`,
                ]),
                ...(scenario.property.holdback
                    ? [
                          [
                              "Holdback released after closing",
                              `+${euro(scenario.property.holdback)}`,
                          ],
                      ]
                    : []),
                ...(scenario.cash.emergencyFund > 0
                    ? [
                          [
                              "Emergency fund, set aside",
                              `−${euro(scenario.cash.emergencyFund)}`,
                          ],
                      ]
                    : []),
                ["**Deployable reserve**", `**${euro(position.deployable)}**`],
            ],
        ),
        "",
        config.amount !== undefined
            ? `The comparisons below use **${euro(reserve)}**, as set in the scenario.`
            : `The comparisons below use **${euro(reserve)}**. Any closing cost not listed ` +
                  "above comes straight off it.",
        "",
    );

    if (reserve <= 0) {
        lines.push("_There is no deployable reserve on these figures._", "");
        return lines.join("\n");
    }

    // --- The three uses, under each candidate allowance -------------------
    const candidates =
        config.allowanceCandidates.length > 0
            ? config.allowanceCandidates
            : [
                  {
                      label: "the product's stated allowance",
                      allowance: (baseProduct.overpaymentAllowance ?? {
                          type: "unlimited",
                      }) as OverpaymentAllowance,
                  },
              ];

    const reserveRow = (label: string, use: ReserveUse) => [
        label,
        euro(use.paidDuringFix),
        euro(use.paidAtEndOfFix),
        euro(use.averageCashHeldDuringFix),
        euro(use.balanceAtEndOfFix),
        euro(use.interestSaved),
        months(use.monthsSaved),
    ];

    const [hold] = compareReserveUses({ loan, reserve, fixedMonths });
    const rows = [reserveRow("Hold it, lump sum when the fix ends", hold)];
    const fastByCandidate = candidates.map((candidate) => {
        const fast = compareReserveUses({
            loan,
            reserve,
            fixedMonths,
            allowance: candidate.allowance as OverpaymentAllowance,
        })[1];
        rows.push(
            reserveRow(
                `Pay in as fast as permitted — if the allowance is ${candidate.label}`,
                fast,
            ),
        );
        return { candidate, fast };
    });

    const nothingPermitted = fastByCandidate.every(
        ({ fast }) => fast.paidDuringFix < 1,
    );

    if (nothingPermitted) {
        lines.push(
            "### A lump sum when the fix ends",
            "",
            "No fee-free overpayment is available during the fix, so the reserve cannot go " +
                "in early without a breakage fee. It waits, and goes in the month the fix " +
                `ends. Post-fix rate taken as ${percent(followOn)}.`,
            "",
            table(
                [
                    "Use",
                    "Paid when the fix ends",
                    "Balance before",
                    "Interest saved",
                    "Term cut",
                ],
                [
                    [
                        "Hold it, lump sum when the fix ends",
                        euro(hold.paidAtEndOfFix),
                        euro(hold.balanceAtEndOfFix),
                        euro(hold.interestSaved),
                        months(hold.monthsSaved),
                    ],
                ],
            ),
            "",
            "That makes the fixed years a saving period rather than an overpaying one: " +
                "whatever is put aside each month joins the lump sum, and the size of that " +
                "lump sum is the main thing you control before the fix ends.",
            "",
        );
    } else {
        lines.push(
            "### Lump sum at the end of the fix, or overpay during it",
            "",
            `Post-fix rate taken as ${percent(followOn)} throughout. Paying in during the fix is ` +
                "limited by the fee-free allowance, and the allowance on this loan is " +
                (config.allowanceCandidates.length > 1
                    ? "**not yet confirmed**, so each candidate is shown."
                    : `${describeAllowance(candidates[0].allowance as OverpaymentAllowance)}.`),
            "",
            table(
                [
                    "Use",
                    "Paid during the fix",
                    "Paid when it ends",
                    "Average cash on hand",
                    "Balance at end of fix",
                    "Interest saved",
                    "Term cut",
                ],
                rows,
            ),
            "",
        );

        for (const { candidate, fast } of fastByCandidate) {
            const gain = fast.interestSaved - hold.interestSaved;
            lines.push(
                `- **If it is ${candidate.label}:** paying in early is worth ` +
                    `**${euro(gain)}** more than holding, and leaves an average of ` +
                    `${euro(fast.averageCashHeldDuringFix)} on hand instead of ${euro(hold.averageCashHeldDuringFix)}.`,
            );
        }

        lines.push(
            "",
            "Holding is never the cheapest in interest. What it buys is the cash: an " +
                "overpayment cannot be called back, and anything paid over the allowance " +
                "during the fix can attract a breakage fee, which this model does not price.",
            "",
        );
    }

    // --- Lump sum ladder at the review -------------------------------------
    if (config.lumpSizes.length > 0) {
        const ladder = compareLumpSumsAtMonth(
            loan,
            config.lumpSizes,
            fixedMonths + 1,
        );
        const targetLtv = scenario.borrowing.switchingLtvPercent;
        const lumpForTarget = requiredLumpSumForLtv(
            balanceAtReview,
            baseCase.price,
            targetLtv ?? 100,
        );

        lines.push(
            "### Sizing the lump sum at the review",
            "",
            `Balance at the end of the fix with nothing overpaid: **${euro(balanceAtReview)}** ` +
                `(${percent(ltvPercent(balanceAtReview, baseCase.price), 1)} of the contract price).`,
            "",
            table(
                [
                    "Lump sum",
                    "Balance after",
                    "LTV after",
                    "As a shorter term: clears in",
                    "Interest saved",
                    "As a lower payment: new monthly",
                    "Monthly fall",
                    "Interest saved",
                ],
                ladder.map((entry) => [
                    euro(entry.amount),
                    euro(entry.balanceAfter),
                    percent(ltvPercent(entry.balanceAfter, baseCase.price), 1),
                    months(entry.reduceTerm.payoffMonth),
                    euro(entry.reduceTerm.interestSaved),
                    euro(entry.reducePayment.monthlyPayment),
                    euro(entry.reducePayment.paymentReduction),
                    euro(entry.reducePayment.interestSaved),
                ]),
            ),
            "",
            targetLtv === null
                ? ""
                : lumpForTarget > 0
                  ? `**${euro(lumpForTarget)} is the lump sum that matters most.** It brings the loan ` +
                    `to ${targetLtv}% of the contract price at the review, which is where most ` +
                    "lenders' cheaper pricing bands start and what a switcher lender wants to see. " +
                    "A rise in the house's value does the same job, but that is not yours to decide."
                  : `The loan is already at or below ${targetLtv}% LTV by the review.`,
            "",
            "Shorter term or lower payment is a real choice at the review, and it is " +
                "made once: the same lump sum either ends the mortgage sooner or cuts the " +
                "monthly outgoing from then on. The shorter term saves more interest every time.",
            "",
        );
    }

    // --- Reserve spent on upgrades -----------------------------------------
    if (config.upgradeSpends.length > 0) {
        const saved = (amount: number) =>
            amount <= 0
                ? 0
                : compareLumpSumsAtMonth(loan, [amount], fixedMonths + 1)[0]
                      .reduceTerm.interestSaved;
        const full = saved(reserve);

        lines.push(
            "### What spending it on the house costs instead",
            "",
            "Every euro that goes on works is a euro that does not go into the mortgage " +
                "at the review. This is the interest that euro would have saved.",
            "",
            table(
                [
                    "Spent on works",
                    "Left for the lump sum",
                    "Interest forgone",
                    "Per €1 spent",
                ],
                config.upgradeSpends
                    .filter((spend) => spend <= reserve)
                    .map((spend) => {
                        const forgone = full - saved(reserve - spend);
                        return [
                            euro(spend),
                            euro(reserve - spend),
                            euro(forgone),
                            `€${(forgone / spend).toFixed(2)}`,
                        ];
                    }),
            ),
            "",
            "Read the last column as the hurdle. Works that save energy clear it out of " +
                "lower bills; works that add space or value clear it on resale; a shed or " +
                "a pergola clears it only if you want the shed or the pergola, which is a " +
                "perfectly good reason as long as it is the one being used.",
            "",
        );
    }

    // --- Cost of holding ----------------------------------------------------
    if (config.depositRates.length > 0) {
        const costs = calculateHoldingCost({
            amount: reserve,
            months: fixedMonths,
            mortgageRatePercent: baseProduct.rate,
            depositRatesPercent: config.depositRates,
            dirtPercent: config.dirtPercent,
        });

        lines.push(
            "### What holding it costs",
            "",
            table(
                [
                    "Deposit rate",
                    `Interest earned after ${percent(config.dirtPercent, 0)} DIRT`,
                    "Mortgage interest it would have cancelled",
                    `Net cost over ${fixedMonths / 12} years`,
                ],
                costs.map((cost) => [
                    percent(cost.depositRatePercent),
                    euro(cost.depositInterestNet),
                    euro(cost.mortgageInterestForgone),
                    euro(cost.netCost),
                ]),
            ),
            "",
            "Deposit interest is taxed and mortgage interest saved is not, so the reserve " +
                `would need to earn **${percent(breakevenDepositRate(baseProduct.rate, config.dirtPercent))}** ` +
                `to cost nothing against a ${percent(baseProduct.rate)} mortgage. Whatever it earns ` +
                "below that is the price of keeping the money within reach.",
            "",
            "This is the cost inside the fix only. Carried through the rest of the term " +
                "the head start compounds, which is why the first table shows a larger gap " +
                "between holding and paying in early than this one does.",
            "",
        );
    }

    return lines.join("\n");
}

function sectionOneOffIncome(
    scenario: Scenario,
    baseCase: PriceCase,
    baseProduct: ProductScenario,
): string {
    const income = scenario.payoff.oneOffIncome;
    if (!income) return "";

    const termMonths = scenario.borrowing.termYearsOptions[0] * 12;
    const fixedMonths = (baseProduct.fixedTermYears ?? 0) * 12;
    const segments = buildRateSegments(toProductLike(baseProduct), termMonths);
    const loan = { principal: baseCase.loan, termMonths, segments };
    const insideFix = income.atMonth <= fixedMonths;
    const reviewMonth = fixedMonths + 1;

    const rows = income.grossAmounts.map((gross) => {
        const net = netOneOffIncome(gross, income.marginalTaxPercent);
        const atArrival = compareLumpSumsAtMonth(
            loan,
            [net],
            income.atMonth,
        )[0];
        const atReview = compareLumpSumsAtMonth(loan, [net], reviewMonth)[0];

        return [
            euro(gross),
            euro(net),
            euro(atArrival.reduceTerm.interestSaved),
            ...(insideFix ? [euro(atReview.reduceTerm.interestSaved)] : []),
            months(atReview.reduceTerm.monthsSaved),
        ];
    });

    return [
        `## §. One-off income: ${income.label}`,
        "",
        `Taxed at a marginal ${percent(income.marginalTaxPercent, 0)}, then put into the ` +
            `mortgage. It arrives in month ${income.atMonth}` +
            (insideFix
                ? ", inside the fix, so whether it can go straight in depends on the overpayment allowance."
                : "."),
        "",
        table(
            [
                "Gross",
                "After tax",
                insideFix
                    ? "Interest saved if paid in on arrival"
                    : "Interest saved",
                ...(insideFix
                    ? ["Interest saved if it waits for the review"]
                    : []),
                "Term cut",
            ],
            rows,
        ),
        "",
        (() => {
            const gross = income.grossAmounts[0];
            const net = netOneOffIncome(gross, income.marginalTaxPercent);
            const saved = compareLumpSumsAtMonth(loan, [net], reviewMonth)[0]
                .reduceTerm.interestSaved;
            return (
                `About ${percent(income.marginalTaxPercent, 0)} goes in tax. Each euro that is ` +
                `left saves roughly €${(saved / net).toFixed(2)} of interest over the life of the ` +
                "loan, so every €1,000 of gross income ends up saving about " +
                `${euro((1000 * saved) / gross)} of interest.`
            );
        })(),
        "",
        ...(insideFix &&
        baseProduct.overpaymentAllowance?.type === "percentOfPayment"
            ? [
                  "Under a payment-based allowance only a small monthly amount can go in " +
                      "during the fix, so in practice this money joins the reserve and " +
                      "waits for the review; the right-hand saving is the one to plan on.",
                  "",
              ]
            : []),
        "",
    ].join("\n");
}

function sectionHousehold(
    scenario: Scenario,
    baseCase: PriceCase,
    baseProduct: ProductScenario,
): string {
    const household = scenario.household;
    if (!household) return "";

    const termMonths = scenario.borrowing.termYearsOptions[0] * 12;
    const payment = calculateMonthlyPayment(
        baseCase.loan,
        baseProduct.rate,
        termMonths,
    );
    const confirmed = scenario.runningCosts.filter((item) => item.confirmed);
    const shared = confirmed.length > 0 ? confirmed : scenario.runningCosts;
    const sharedMonthly = totalMonthlyRunningCosts(shared);
    const totalCost = payment + sharedMonthly;

    const members = household.members.map((member) => ({ ...member }));
    const current = splitHouseholdCosts(totalCost, members);

    const memberRow = (split: HouseholdSplit) =>
        split.members.map((member) => [
            member.label,
            euro(member.netMonthlyIncome),
            percent(member.incomeSharePercent, 0),
            euro(member.contribution),
            euro(member.proportionalShare),
            Math.abs(member.overProportional) < 1
                ? "—"
                : `${member.overProportional > 0 ? "+" : "−"}${euro(Math.abs(member.overProportional))}`,
            Number.isFinite(member.costToIncomePercent)
                ? percent(member.costToIncomePercent, 0)
                : "—",
            euro(member.leftOver),
        ]);

    const lines: string[] = [
        "## §. Who pays what, and what happens if an income changes",
        "",
        `Shared housing costs: **${euro(totalCost)}/month** — the ${euroPrecise(payment)} ` +
            `mortgage plus ${euro(sharedMonthly)} of ` +
            (confirmed.length > 0 ? "confirmed" : "running") +
            ` costs (${shared.map((item) => item.label).join(", ")}).` +
            (confirmed.length > 0 &&
            confirmed.length < scenario.runningCosts.length
                ? " Estimated costs such as energy are left out here and would add to it."
                : ""),
        "",
        "### As agreed",
        "",
        table(
            [
                "",
                "Net income",
                "Share of income",
                "Pays",
                "A strictly proportional share",
                "Difference",
                "Of own income",
                "Left over",
            ],
            memberRow(current),
        ),
        "",
        "Left over is after the contribution and any personal commitments listed in " +
            "the scenario, and before everything else either of you spends.",
        "",
    ];

    if (household.scenarios.length > 0) {
        const outcomes = assessIncomeScenarios(
            totalCost,
            members,
            household.scenarios,
        );

        lines.push("### If an income changes", "");

        for (const outcome of outcomes) {
            lines.push(
                `**${outcome.label}**`,
                "",
                table(
                    [
                        "",
                        "Net income",
                        "Pays as agreed",
                        "Left over",
                        "Pays if re-split by income",
                        "Left over",
                    ],
                    outcome.asAgreed.members.map((member, index) => {
                        const proportional =
                            outcome.proportional.members[index];
                        return [
                            member.label,
                            euro(member.netMonthlyIncome),
                            euro(member.contribution),
                            member.leftOver < 0
                                ? `⚠ ${euro(member.leftOver)}`
                                : euro(member.leftOver),
                            euro(proportional.contribution),
                            proportional.leftOver < 0
                                ? `⚠ ${euro(proportional.leftOver)}`
                                : euro(proportional.leftOver),
                        ];
                    }),
                ),
                "",
            );
        }

        lines.push(
            "The scenarios are illustrations, not forecasts. The point is which " +
                "arrangement bends: a fixed contribution holds until the income behind " +
                "it goes, and then fails all at once; a proportional split moves the " +
                "weight early and keeps both of you solvent for longer.",
            "",
        );
    }

    return lines.join("\n");
}

function sectionPayoffPlans(
    scenario: Scenario,
    baseCase: PriceCase,
    baseProduct: ProductScenario,
): string {
    const plans = scenario.payoff.plans;
    if (plans.length === 0) return "";

    const termYears = scenario.borrowing.termYearsOptions[0];
    const termMonths = termYears * 12;
    const fixedMonths = (baseProduct.fixedTermYears ?? 0) * 12;
    const followOn = baseProduct.followOnRate ?? baseProduct.rate;
    const segments = buildRateSegments(toProductLike(baseProduct), termMonths);
    const allowance = baseProduct.overpaymentAllowance as
        | OverpaymentAllowance
        | undefined;
    const baseline = amortise({
        principal: baseCase.loan,
        termMonths,
        segments,
    });

    const results = plans.map((plan) => {
        const result = amortise({
            principal: baseCase.loan,
            termMonths,
            segments,
            allowance,
            allowanceEndMonth: fixEnd(baseProduct),
            overpaymentSchedule: [
                { fromMonth: 1, monthlyAmount: plan.monthlyDuringFix },
                {
                    fromMonth: fixedMonths + 1,
                    monthlyAmount: plan.monthlyAfterFix,
                },
            ],
            lumpSums:
                plan.lumpAtReview > 0
                    ? { [fixedMonths + 1]: plan.lumpAtReview }
                    : {},
        });
        const appliedDuringFix =
            fixedMonths > 0
                ? result.months
                      .filter((m) => m.month <= fixedMonths)
                      .reduce((sum, m) => sum + m.overpayment, 0) / fixedMonths
                : 0;

        return { plan, result, appliedDuringFix };
    });

    // With nothing going in during the fix, that column and its commentary
    // would only be noise.
    const anyDuringFix = plans.some((plan) => plan.monthlyDuringFix > 0);

    const best = results.reduce((a, b) =>
        b.result.totalInterest < a.result.totalInterest ? b : a,
    );

    return [
        "## §. Paying it off: whole plans, start to finish",
        "",
        `${euro(baseCase.loan)} over ${termYears} years, ${percent(baseProduct.rate)} for the ` +
            `first ${fixedMonths / 12} years and ${percent(followOn)} assumed after. Each plan is ` +
            "what goes in during the fix, as a lump sum when it ends, and every month after.",
        "",
        table(
            [
                "Plan",
                ...(anyDuringFix ? ["Monthly during the fix"] : []),
                "Lump sum at the end of the fix",
                "Monthly after",
                "Mortgage-free in",
                "Years saved",
                "Total interest",
                "Interest saved",
            ],
            results.map(({ plan, result, appliedDuringFix }) => [
                plan.label,
                ...(anyDuringFix
                    ? [
                          plan.monthlyDuringFix === 0
                              ? "—"
                              : appliedDuringFix < plan.monthlyDuringFix - 0.5
                                ? `⚠ ${euro(appliedDuringFix)}`
                                : euro(plan.monthlyDuringFix),
                      ]
                    : []),
                plan.lumpAtReview === 0 ? "—" : euro(plan.lumpAtReview),
                plan.monthlyAfterFix === 0 ? "—" : euro(plan.monthlyAfterFix),
                months(result.payoffMonth),
                result.monthsSaved === 0 ? "—" : months(result.monthsSaved),
                euro(result.totalInterest),
                result.monthsSaved === 0
                    ? "—"
                    : euro(baseline.totalInterest - result.totalInterest),
            ]),
        ),
        "",
        results.some(
            ({ plan, appliedDuringFix }) =>
                appliedDuringFix < plan.monthlyDuringFix - 0.5,
        )
            ? `⚠ is what the fee-free allowance (${describeAllowance(allowance)}) lets in ` +
              "during the fix when the plan asks for more."
            : "",
        "",
        `**${best.plan.label}** clears the mortgage in ${months(best.result.payoffMonth)} and ` +
            `saves ${euro(baseline.totalInterest - best.result.totalInterest)} — ` +
            `${percent(((baseline.totalInterest - best.result.totalInterest) / baseline.totalInterest) * 100, 0)} ` +
            "of the interest the loan would otherwise cost.",
        "",
        anyDuringFix
            ? "Three things do the work, in this order: the lump sum when the fix ends, " +
              "because it is the largest amount and lands earliest; the monthly amount " +
              "afterwards, because it runs for decades; and the small monthly amount " +
              "during the fix, which matters least but costs nothing to automate."
            : "Two things do the work: the lump sum when the fix ends, because it is " +
              "the largest amount and lands earliest, and the monthly amount afterwards, " +
              "because it runs for decades. Nothing goes into the mortgage during the " +
              "fix, so what is saved in those years decides how big the lump sum is.",
        "",
    ]
        .filter((line, index, all) => line !== "" || all[index - 1] !== "")
        .join("\n");
}

function sectionInvesting(
    scenario: Scenario,
    baseProduct: ProductScenario,
): string {
    const config = scenario.payoff.investing;
    if (!config) return "";

    const followOn = baseProduct.followOnRate ?? baseProduct.rate;
    const tax = {
        type: "exitTax" as const,
        ratePercent: config.exitTaxPercent,
        deemedDisposalYears: config.deemedDisposalYears,
    };
    const run = (mortgageRate: number) =>
        compareOverpaymentVsInvesting({
            monthlyAmount: config.monthlyAmount,
            mortgageRate,
            years: config.years,
            returnsPercent: config.returnsPercent,
            tax,
        });

    const atFollowOn = run(followOn);
    const atFixed = run(baseProduct.rate);
    const pension = scenario.payoff.pension;
    const pensionResult = pension
        ? compareOverpaymentVsPension({
              monthlyAmount: config.monthlyAmount,
              mortgageRate: followOn,
              marginalReliefPercent: pension.marginalReliefPercent,
              expectedPensionReturnPercent: pension.expectedReturnPercent,
              years: config.years,
              drawdownTaxPercent: pension.drawdownTaxPercent,
          })
        : undefined;

    return [
        "## §. Overpay, or invest it instead",
        "",
        `${euro(config.monthlyAmount)} a month for ${config.years} years, either into the ` +
            `mortgage or into a fund taxed at ${percent(config.exitTaxPercent, 0)} exit tax with a ` +
            `deemed disposal every ${config.deemedDisposalYears} years.`,
        "",
        `Overpaying is worth **${euro(atFollowOn.mortgageValue)}** at ${percent(followOn)}: the ` +
            "money plus the interest it cancels, tax-free and certain.",
        "",
        table(
            [
                "If the market returns",
                "Invested, after tax",
                "Tax paid",
                "Against overpaying",
            ],
            atFollowOn.outcomes.map((outcome) => [
                `${percent(outcome.annualReturnPercent, 0)} a year`,
                euro(outcome.netValue),
                euro(outcome.taxPaid),
                outcome.investingWins
                    ? `Investing ahead by ${euro(outcome.advantage)}`
                    : `Overpaying ahead by ${euro(-outcome.advantage)}`,
            ]),
        ),
        "",
        atFollowOn.breakevenReturnPercent !== undefined
            ? `**Investing has to return ${percent(atFollowOn.breakevenReturnPercent)} a year, ` +
              `before tax, just to match overpaying at ${percent(followOn)}**` +
              (atFixed.breakevenReturnPercent !== undefined
                  ? ` (${percent(atFixed.breakevenReturnPercent)} against the ${percent(baseProduct.rate)} fixed rate).`
                  : ".") +
              " That is close to what shares have returned over the long run, so on " +
              "average the two come out about level — and one of them is guaranteed."
            : "Investing cannot match overpaying at any return tested.",
        "",
        pensionResult
            ? `For comparison, the same ${euro(config.monthlyAmount)} of take-home pay into a ` +
              `pension at ${percent(pension?.expectedReturnPercent)} comes to ` +
              `**${euro(pensionResult.pensionValueNet)}** after tax, because tax relief turns ` +
              `it into ${euro(pensionResult.grossPensionContribution)} going in. That is the ` +
              "one that beats overpaying on expectation; a taxable fund does not."
            : "",
        "",
        "The return is not the whole comparison. A fund can be sold in an emergency " +
            "and an overpayment cannot be taken back; a fund can also be down by a " +
            "third in the year you need it. Dividends, fund charges and the annual " +
            "ups and downs are not modelled here.",
        "",
    ]
        .filter((line, index, all) => line !== "" || all[index - 1] !== "")
        .join("\n");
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

/**
 * Renumber `## N.` and `## §.` headings sequentially.
 *
 * Sections are skipped when a scenario omits their inputs, so the numbers have
 * to be derived from what actually rendered rather than written into each
 * section. Sections 1-3 always render, which keeps cross-references to them
 * valid.
 */
function numberSections(report: string): string {
    let next = 1;
    return report.replace(/^## (?:§|\d+)\. /gm, () => `## ${next++}. `);
}

export function buildReport(scenario: Scenario): string {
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

    const report = [
        header,
        sectionLoanAsOffered(scenario, baseCase, baseProduct),
        sectionCostOfBorrowing(scenario, priceCases),
        sectionFixLength(scenario, baseCase),
        sectionOverpaymentToTargetLtv(scenario, baseCase, baseProduct),
        sectionBufferFirstVsOverpayFirst(scenario, baseCase, baseProduct),
        sectionGreenUpgrade(scenario, baseCase, baseProduct),
        sectionSwitchValue(scenario, baseCase, baseProduct),
        sectionRunningCosts(scenario, baseCase, baseProduct),
        sectionCashAndCeiling(scenario, priceCases),
        sectionRateReview(scenario, baseCase, baseProduct),
        sectionPayoffPlans(scenario, baseCase, baseProduct),
        sectionReserve(scenario, baseCase, baseProduct),
        sectionOverpaymentLadder(scenario, baseCase, baseProduct),
        sectionSteppedCapacity(scenario, baseCase, baseProduct),
        sectionDepositStrategies(scenario, baseCase, baseProduct),
        sectionOverpaymentEffect(scenario, baseCase, baseProduct),
        sectionLumpSumTiming(scenario, baseCase, baseProduct),
        sectionEnergyUpgrade(scenario, baseCase, baseProduct),
        sectionOneOffIncome(scenario, baseCase, baseProduct),
        sectionHousehold(scenario, baseCase, baseProduct),
        sectionInvesting(scenario, baseProduct),
        sectionPensionComparison(scenario, baseProduct),
        sectionEquityOutlook(scenario, baseCase, baseProduct),
        sectionValuationShortfall(scenario, baseCase),
        sectionOpenQuestions(scenario),
    ]
        .filter(Boolean)
        .join("\n");

    return numberSections(report);
}
