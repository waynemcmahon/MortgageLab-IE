import { z } from "zod";
import { BER_RATINGS } from "@/lib/constants/ber";

/**
 * A personal purchase scenario: everything needed to analyse one property
 * purchase end-to-end (price, borrowing, cash, running costs, products).
 *
 * Scenario files hold real personal financial data. Keep them out of version
 * control - see `scenarios/README.md`. Only `scenarios/example.json` (fictional
 * data) is committed.
 *
 * All monetary amounts are in **euros** (not cents). Rates are percentages
 * (3.6 means 3.6%).
 */

const BerSchema = z.enum(BER_RATINGS);

export const CostItemSchema = z.object({
    id: z.string(),
    label: z.string(),
    /** Amount per `frequency`, in euros. */
    amount: z.number().nonnegative(),
    frequency: z.enum(["monthly", "annual", "once"]).default("monthly"),
    /** Optional upper bound when the cost is a quoted range. */
    amountHigh: z.number().nonnegative().optional(),
    notes: z.string().optional(),
});
export type CostItem = z.infer<typeof CostItemSchema>;

export const RUNNING_COST_CATEGORIES = [
    "energy",
    "insurance",
    "tax",
    "protection",
    "maintenance",
    "other",
] as const;
export const RunningCostCategorySchema = z.enum(RUNNING_COST_CATEGORIES);
export type RunningCostCategory = z.infer<typeof RunningCostCategorySchema>;

export const RunningCostItemSchema = CostItemSchema.extend({
    frequency: z.enum(["monthly", "annual"]).default("monthly"),
    category: RunningCostCategorySchema.default("other"),
    /** Annual inflation for this item, as a percentage. Falls back to the scenario default. */
    inflationRate: z.number().optional(),
    /** Taken from a policy, bill or loan offer rather than estimated. */
    confirmed: z.boolean().optional(),
});
export type RunningCostItem = z.infer<typeof RunningCostItemSchema>;

export const ContingencySchema = CostItemSchema.extend({
    frequency: z.literal("once").default("once"),
    /** Rough probability the cost lands, 0-1. Used for expected-value totals. */
    likelihood: z.number().min(0).max(1).default(1),
});
export type Contingency = z.infer<typeof ContingencySchema>;

export const PropertySchema = z.object({
    label: z.string(),
    purchasePrice: z.number().positive(),
    /**
     * Valuations to stress-test against. Lenders advance on the lower of price
     * and valuation, so LTV targets must be run against each of these.
     */
    valuations: z.array(z.number().positive()).min(1),
    /** Alternative prices to run the whole analysis against. */
    priceScenarios: z
        .array(
            z.object({
                label: z.string(),
                price: z.number().positive(),
            }),
        )
        .default([]),
    /**
     * Contracts are signed and the loan offer issued. Drops the sections that
     * only matter while still choosing a price or a product.
     */
    contracted: z.boolean().default(false),
    /**
     * Money the solicitor holds at closing and releases back to the buyers.
     * The contract price is unchanged; the cash returns to the reserve.
     */
    holdback: z.number().nonnegative().optional(),
    ber: BerSchema.optional(),
    /** BER reachable after upgrade works, for green-rate analysis. */
    targetBer: BerSchema.optional(),
    floorAreaSqm: z.number().positive().optional(),
});
export type PropertyScenario = z.infer<typeof PropertySchema>;

export const BorrowingSchema = z.object({
    /** Hard cap from the lender's assessment, in euros. */
    borrowingCap: z.number().positive(),
    /** The lender's LTV limit, used for valuation-shortfall maths. */
    maxLtvPercent: z.number().min(1).max(100).default(90),
    /**
     * The LTV actually being taken, when it is below the lender's limit - e.g.
     * putting a 20% deposit in when 10% would be allowed. Sets the loan for the
     * whole report. Falls back to `maxLtvPercent`.
     */
    plannedLtvPercent: z.number().min(1).max(100).optional(),
    /** Terms to test, in years. */
    termYearsOptions: z.array(z.number().int().positive()).min(1),
    /**
     * The loan as offered, when it is fixed by a loan offer rather than
     * derived from an LTV. Takes precedence over `plannedLtvPercent`.
     */
    loanAmount: z.number().positive().optional(),
    /**
     * LTV a switcher lender requires, the overpayment target. `null` when no
     * LTV target is being worked toward; the sections built on it are skipped.
     */
    switchingLtvPercent: z.number().min(1).max(100).nullable().default(80),
    /**
     * The month the loan was drawn down, as `YYYY-MM`. Mortgage month N is the
     * Nth month after it, so a 4-year fix drawn in 2026-12 ends in 2030-12.
     * Without it, dates are shown as years into the mortgage.
     */
    drawdownDate: z
        .string()
        .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Expected YYYY-MM")
        .optional(),
});
export type BorrowingScenario = z.infer<typeof BorrowingSchema>;

export const CashSchema = z.object({
    available: z.number().nonnegative(),
    /** Plan fails if post-closing cash falls below this. */
    minimumBuffer: z.number().nonnegative(),
    monthlySavingCapacityLow: z.number().nonnegative(),
    monthlySavingCapacityHigh: z.number().nonnegative(),
    netMonthlyIncome: z.number().nonnegative().optional(),
    /** Cash kept aside after closing and never counted as deployable. */
    emergencyFund: z.number().nonnegative().default(0),
});
export type CashScenario = z.infer<typeof CashSchema>;

export const OverpaymentAllowanceSchema = z.discriminatedUnion("type", [
    z.object({
        type: z.literal("flat"),
        amount: z.number().nonnegative(),
    }),
    z.object({
        type: z.literal("percentOfBalance"),
        percent: z.number().nonnegative(),
    }),
    z.object({
        type: z.literal("percentOfPayment"),
        percent: z.number().nonnegative(),
        minMonthly: z.number().nonnegative().optional(),
    }),
    z.object({ type: z.literal("unlimited") }),
]);

export const ProductSchema = z.object({
    id: z.string(),
    lender: z.string(),
    name: z.string(),
    rate: z.number().positive(),
    /** Rate after the fixed period ends. Omit for variable products. */
    followOnRate: z.number().positive().optional(),
    fixedTermYears: z.number().int().nonnegative().optional(),
    /**
     * Fee-free overpayment allowance per year. Either a flat euro amount or a
     * percentage of the outstanding balance at the start of each year.
     */
    overpaymentAllowance: OverpaymentAllowanceSchema.optional(),
    /**
     * The repayment quoted on the loan offer, to check the model reproduces it.
     */
    quotedMonthlyPayment: z.number().positive().optional(),
    /** Whether this lender will actually lend on the property. */
    available: z.boolean().default(true),
    notes: z.string().optional(),
});
export type ProductScenario = z.infer<typeof ProductSchema>;

export const UpgradePhaseSchema = z.object({
    id: z.string(),
    label: z.string(),
    costLow: z.number().nonnegative(),
    costHigh: z.number().nonnegative(),
    /** Grant refunded after the works, so the gross still has to be funded. */
    grant: z.number().nonnegative().default(0),
    when: z.string().optional(),
});
export type UpgradePhaseScenario = z.infer<typeof UpgradePhaseSchema>;

export const GreenUpgradeSchema = z.object({
    /** Cost of the works after grants, in euros. */
    netCost: z.number().nonnegative(),
    grantsAvailable: z.number().nonnegative().default(0),
    /** A phased plan, costed gross and net of grants. */
    phases: z.array(UpgradePhaseSchema).default([]),
    /** A loan taken to fund the works, running alongside the mortgage. */
    loan: z
        .object({
            label: z.string().default("Energy loan"),
            amount: z.number().positive(),
            ratePercent: z.number().positive(),
            termYears: z.number().positive(),
            /** Month of the mortgage the loan starts. */
            startMonth: z.number().int().positive().default(1),
        })
        .optional(),
    /** Rate reduction unlocked at refix, in percentage points. */
    rateReduction: z.number().nonnegative(),
    /** Expected monthly energy saving from the upgrade, in euros. */
    monthlyEnergySaving: z.number().nonnegative().default(0),
});
export type GreenUpgrade = z.infer<typeof GreenUpgradeSchema>;

export const DepositStrategySchema = z.object({
    id: z.string(),
    label: z.string(),
    /** LTV to borrow at, which sets the loan and so the deposit. */
    ltvPercent: z.number().min(1).max(100),
    /** An optional lump sum later, e.g. redeploying a retained buffer. */
    lumpSum: z
        .object({
            amount: z.number().positive(),
            atYear: z.number().int().positive(),
        })
        .optional(),
});
export type DepositStrategyScenario = z.infer<typeof DepositStrategySchema>;

export const PensionComparisonSchema = z.object({
    /** Income tax relief on pension contributions, as a percentage. */
    marginalReliefPercent: z.number().min(0).max(100),
    expectedReturnPercent: z.number(),
    /** Tax on the portion of the pot not drawn tax-free. Defaults to the relief rate. */
    drawdownTaxPercent: z.number().min(0).max(100).optional(),
    /** Horizon over which to compare. */
    years: z.number().int().positive().default(20),
});
export type PensionComparisonScenario = z.infer<typeof PensionComparisonSchema>;

/** Optional extra analyses: each section is skipped when its field is absent. */
export const PayoffOptionsSchema = z.object({
    /** Monthly overpayments to tabulate, in euros. */
    overpaymentLadder: z.array(z.number().nonnegative()).default([]),
    /** A lump sum tested at several points in the term. */
    lumpSum: z
        .object({
            amount: z.number().positive(),
            atYears: z.array(z.number().int().positive()).min(1),
        })
        .optional(),
    /** Overpayment to use when comparing term reduction against payment reduction. */
    effectComparisonAmount: z.number().positive().optional(),
    /** Years at which to report the balance of the loan as offered. */
    balanceAtYears: z.array(z.number().int().positive()).default([]),
    /** A cash reserve held alongside the mortgage, and the ways to use it. */
    reserve: z
        .object({
            /** The deployable reserve. Derived from the cash position if omitted. */
            amount: z.number().nonnegative().optional(),
            /** Lump sums to test at the end of the fix. */
            lumpSizes: z.array(z.number().positive()).default([]),
            /** Amounts that might go on upgrades instead. */
            upgradeSpends: z.array(z.number().positive()).default([]),
            /** Deposit rates to price the cost of holding cash at. */
            depositRates: z.array(z.number().nonnegative()).default([0, 2, 3]),
            dirtPercent: z.number().min(0).max(100).default(33),
            /**
             * Allowances to run the comparison under, when the real one has
             * not been confirmed from the loan offer.
             */
            allowanceCandidates: z
                .array(
                    z.object({
                        label: z.string(),
                        allowance: OverpaymentAllowanceSchema,
                    }),
                )
                .default([]),
        })
        .optional(),
    /** A one-off piece of income, taxed and then put toward the mortgage. */
    oneOffIncome: z
        .object({
            label: z.string(),
            grossAmounts: z.array(z.number().positive()).min(1),
            marginalTaxPercent: z.number().min(0).max(100),
            /** Month of the mortgage the money arrives. */
            atMonth: z.number().int().positive(),
        })
        .optional(),
    /**
     * Whole payoff plans to compare end to end: what goes in during the fix,
     * as a lump sum when it ends, and each month afterwards.
     */
    plans: z
        .array(
            z.object({
                label: z.string(),
                monthlyDuringFix: z.number().nonnegative().default(0),
                lumpAtReview: z.number().nonnegative().default(0),
                monthlyAfterFix: z.number().nonnegative().default(0),
            }),
        )
        .default([]),
    /** Investing the money instead of overpaying, after tax. */
    investing: z
        .object({
            monthlyAmount: z.number().positive(),
            years: z.number().int().positive().default(20),
            /** Annual returns, before tax, to show the outcome at. */
            returnsPercent: z.array(z.number()).min(1),
            exitTaxPercent: z.number().min(0).max(100).default(38),
            deemedDisposalYears: z.number().int().positive().default(8),
        })
        .optional(),
    /** Deposit sizes to compare at a single purchase price. */
    depositStrategies: z.array(DepositStrategySchema).default([]),
    /** An overpayment that changes part-way, e.g. a second income arriving. */
    steppedOverpayment: z
        .object({
            label: z.string(),
            steps: z
                .array(
                    z.object({
                        fromMonth: z.number().int().positive(),
                        monthlyAmount: z.number().nonnegative(),
                    }),
                )
                .min(1),
        })
        .optional(),
    pension: PensionComparisonSchema.optional(),
});
export type PayoffOptions = z.infer<typeof PayoffOptionsSchema>;

export const EquityOutlookSchema = z.object({
    /** Annual house price growth rates to test, as percentages. */
    growthRates: z.array(z.number()).min(1),
    atYears: z.array(z.number().int().positive()).min(1),
    /** Estate agent, legal and related costs on sale, as a percentage of price. */
    sellingCostPercent: z.number().nonnegative().default(2),
    /** Max LTV on the next purchase, which sets how far the deposit stretches. */
    nextPurchaseLtvPercent: z.number().min(1).max(100).default(90),
    /** Cash saved each month, which adds to the deposit on a trade-up. */
    monthlySaving: z.number().nonnegative().default(0),
    /** A trade-up price to test the position against. */
    targetPrice: z.number().positive().optional(),
});
export type EquityOutlook = z.infer<typeof EquityOutlookSchema>;

export const HouseholdSchema = z.object({
    members: z
        .array(
            z.object({
                id: z.string(),
                label: z.string(),
                netMonthlyIncome: z.number().nonnegative(),
                /** An agreed fixed monthly contribution, if there is one. */
                fixedContribution: z.number().nonnegative().optional(),
                /** Personal monthly commitments outside the shared costs. */
                otherCommitments: z.number().nonnegative().optional(),
            }),
        )
        .min(1),
    /** Income changes to test the arrangement against. */
    scenarios: z
        .array(
            z.object({
                label: z.string(),
                incomes: z.record(z.string(), z.number().nonnegative()),
            }),
        )
        .default([]),
});
export type Household = z.infer<typeof HouseholdSchema>;

export const AssumptionsSchema = z.object({
    /** Rate movements to stress-test at refix, in percentage points. */
    refixRateShocks: z.array(z.number()).default([0, 1, 2]),
    /** Default annual inflation applied to running costs, as a percentage. */
    runningCostInflation: z.number().default(2),
    switchingLegalCost: z.number().nonnegative().default(1400),
    switchingValuationCost: z.number().nonnegative().default(185),
    switcherCashback: z.number().nonnegative().default(0),
    /** Rate assumed available on switching at the target LTV. */
    switchTargetRate: z.number().positive().optional(),
    /**
     * Absolute rates to rerun the post-fix term at, as percentages. Clearer
     * than shocks when the candidate rates are already known.
     */
    refixRates: z.array(z.number().positive()).default([]),
});
export type Assumptions = z.infer<typeof AssumptionsSchema>;

export const ScenarioSchema = z.object({
    label: z.string(),
    asOf: z.string(),
    property: PropertySchema,
    borrowing: BorrowingSchema,
    cash: CashSchema,
    closingCosts: z.array(CostItemSchema).default([]),
    /** Works planned or at risk after closing. */
    postPurchaseWorks: z.array(ContingencySchema).default([]),
    runningCosts: z.array(RunningCostItemSchema).default([]),
    products: z.array(ProductSchema).default([]),
    greenUpgrade: GreenUpgradeSchema.optional(),
    assumptions: AssumptionsSchema.prefault({}),
    payoff: PayoffOptionsSchema.prefault({}),
    household: HouseholdSchema.optional(),
    equity: EquityOutlookSchema.optional(),
    /** Free-form notes - open questions, lender status, etc. */
    openQuestions: z.array(z.string()).default([]),
});
export type Scenario = z.infer<typeof ScenarioSchema>;
