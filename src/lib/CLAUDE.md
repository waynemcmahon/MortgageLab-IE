# src/lib

Business logic layer. Components should be thin - move pure JS functions here.

## Directory Guide

| Directory    | What goes here                                                           |
| ------------ | ------------------------------------------------------------------------ |
| utils/       | Pure helper functions (currency formatting, date transforms, borrowing calcs) |
| mortgage/    | Financial math (payments, APRC, overpayments, breakeven, simulation, self-build, running costs, purchase costs, strategy) |
| stores/      | Nanostores state management                                              |
| schemas/     | Zod validation schemas (source of truth for types)                       |
| constants/   | Business rules (Central Bank limits, BER ratings)                        |
| data/        | Data fetching from JSON files                                            |
| share/       | URL compression and shareable link generation (rates, borrowing, breakeven, simulate-compare, rates-history) |
| storage/     | localStorage persistence                                                 |
| hooks/       | React custom hooks (e.g., `useIsDesktop`)                                |
| export/      | PDF/Excel/CSV export (lazy-loaded jsPDF, ExcelJS). Includes share URL in PDFs. |

## Key Patterns

### Nanostores Conventions

- Prefix atoms with `$` (e.g., `$formValues`, `$rates`)
- Computed stores derive from atoms: `$ltv = computed([$property, $mortgage], ...)`
- Actions are plain functions that call `.set()` on atoms

### Currency Precision

Currency stored in **cents** internally (×100) to avoid floating-point errors. Use `parseCurrency()` for parsing and `formatCurrency()` or `formatCurrencyFromCents()` for display. Chart components use cents-based formatters from `utils/chart.ts`.

### Stack-Based Rate Periods (Simulate)

Rate periods don't store startMonth. Position in array determines start:

- Period 1 starts at month 1
- Period 2 starts after period 1's duration
- `durationMonths: 0` means "until end of mortgage"

### Overpayment Policies

Three types: percentage of balance, percentage of monthly payment, flat amount. Balance-based uses year-start balance, not current. Key functions in `mortgage/overpayments.ts`:

- `calculateTotalOverpaymentAllowance()` - total allowance over a period (handles decreasing balance for balance-based policies)
- `createOverpaymentMaps()` - split applied overpayments by type (one-time vs recurring)

### Self-Build Simulation

Self-build mortgages have staged drawdowns. Key concepts:

- `SelfBuildConfig` in schemas/simulate.ts defines drawdown stages
- Balance increases during construction as drawdowns occur
- `constructionRepaymentType`: "interest_only" or "interest_and_capital"
- "Maximize Overpayment" starts after final drawdown (avoids allowance issues on partial balance)

### Scenario Analysis Modules

Nine modules support whole-purchase analysis, driven by a scenario file
(`schemas/scenario.ts`) rather than the simulate store. They are **unit-agnostic**:
pass euros and you get euros back. Rates are percentages, so `3.6` means 3.6%.

| File                     | Key exports                                                                 |
| ------------------------ | --------------------------------------------------------------------------- |
| `running-costs.ts`       | `projectRunningCosts()`, `calculateOwnershipCost()`, `calculateAffordabilityHeadroom()`, `summariseByCategory()` |
| `purchase-costs.ts`      | `calculateCashToClose()`, `assessCashBuffer()`, `calculateContingencyExposure()`, `findMaxAffordablePrice()` |
| `overpayment-strategy.ts`| `amortise()`, `solveMonthlyOverpaymentForLtv()`, `findLtvCrossingMonth()`     |
| `strategy.ts`            | `calculateProductCost()`, `assessProductRobustness()`, `analyseSwitch()`, `calculateGreenUpgradePayback()` |
| `payoff-options.ts`      | `compareOverpaymentLadder()`, `compareLumpSumTiming()`, `compareOverpaymentEffects()`, `compareDepositStrategies()`, `compareOverpaymentVsPension()` |
| `equity.ts`              | `projectEquity()`, `projectTradeUpPosition()`, `projectPropertyValue()` |
| `secondary-loan.ts`      | `summariseSimpleLoan()`, `projectCombinedOutgoings()`, `summariseUpgradeCost()` |
| `reserve.ts`             | `compareReserveUses()`, `compareLumpSumsAtMonth()`, `calculateHoldingCost()`, `breakevenDepositRate()` |
| `household-split.ts`     | `splitHouseholdCosts()`, `assessIncomeScenarios()` |

Gotchas:

- `amortise()` caps overpayments at the fee-free allowance by default. Pass
  `respectAllowance: false` to apply the full amount and report the excess in
  `totalOverAllowance` instead. A report that quotes the requested overpayment
  without checking what was actually applied will overstate the plan.
- The allowance resets on **mortgage** years (12-month blocks from month 1), not
  calendar years. `mortgage/overpayments.ts` uses calendar years - the two are
  not interchangeable.
- `solveMonthlyOverpaymentForLtv()` treats `maxMonthlyOverpayment` as a hard
  budget ceiling when supplied, and reports `reachable: false` past it. Omit it
  and the solver grows its own bound until the target is met.
- `overpaymentEffect: "reduceTerm"` (the default) keeps the payment and shortens
  the mortgage; `"reducePayment"` keeps the end date and lowers the payment. The
  first always costs less interest.
- `assessProductRobustness()` applies each rate shock for the whole remaining
  term, which structurally favours the longest fix. Use it to rank products at
  equal fix length, not to pick a fix length.
- `amortise()` tracks a **scheduled balance** alongside the real one: the
  balance the contract would show had nothing been overpaid. Rate changes
  reprice against that under `reduceTerm`, so a voluntary overpayment is never
  handed back as a lower scheduled payment. Repricing the actual balance
  instead resets the loan to the full term and makes a late lump sum look
  better than an early one - the bug that regression test
  "saves more from an earlier lump sum, across a rate change" pins down.
- `compareDepositStrategies()` needs `monthlySaving` whenever a strategy pays a
  lump sum after year one, or the buffer is judged as if nothing had been saved
  in between. Borrowing more and paying a lump sum later can beat a bigger
  deposit outright, because the higher scheduled payment persists against the
  reduced balance.
- `projectTradeUpPosition()` needs `maxBorrowing`, or the next purchase price is
  a deposit calculation with no lender in it. At 90% LTV a deposit stretches
  tenfold, so the borrowing cap starts binding once net proceeds pass
  `maxBorrowing / 9`.
- `compareOverpaymentVsPension()` is arithmetic, not advice: no age-related
  contribution limits, employer match, Standard Fund Threshold or fund charges,
  and it says nothing about the mortgage return being certain where the
  pension's is not.
- `amortise()`'s `overpaymentSchedule` supersedes `monthlyOverpayment` and
  `overpaymentStartMonth` entirely - it does not add to them. Use it for a
  capacity that steps part-way through (a second income, or a short loan
  finishing and freeing its payment).
- `summariseUpgradeCost()` separates `upfrontFunding` (gross, since grants are
  refunded after the works) from `netLow`/`netHigh`. Reporting the total gross
  as one upfront call overstates it when the plan is phased over years - group
  by timing first. A phase whose grant exceeds its cost nets to zero, not to a
  profit.
- `projectCombinedOutgoings()` attributes a step to a loan starting or
  finishing where it can, and otherwise to the mortgage payment changing. Pass
  `mortgagePaymentForMonth` from a real schedule so a rate change shows up.
- Overpayment allowances come in two shapes. `flat` and `percentOfBalance` are
  **yearly** and accumulate; `percentOfPayment` is **monthly** and does not, so
  unused months buy nothing toward a lump sum. `data/lenders.json` records
  BOI as payment-based (`fixed-10pct-monthly`) - check it before taking a
  balance-based figure on trust, the two differ by two orders of magnitude.
- Pass `allowanceEndMonth` (the end of the fix; `allowanceEndMonthFor()` in
  `strategy.ts`) or the allowance caps the whole term. A lump sum the month
  after a fix ends is free, and modelling it as capped hides the main option.
- `maxTotalOverpayment` models a fixed pot paid in as fast as permitted: offer
  the whole pot every month and let the allowance decide what lands.
- `compareReserveUses()` and `calculateHoldingCost()` measure different things.
  The first is over the whole term, the second inside the fix only; the early
  head start compounds, so the first gap is the larger.
- `splitHouseholdCosts()` honours fixed contributions first and shares the
  remainder by income. `assessIncomeScenarios()` returns both the arrangement
  as agreed and a re-proportioned one, because a fixed contribution is what
  breaks when the income behind it goes.
- `projectTradeUpPosition()`'s `monthlySaving` and the overpayment comparisons
  draw on the **same budget**. A report that shows both without saying so
  implies the money can be spent twice.

### Scenario Report (`scenario/`)

`report.ts` builds the report as markdown and is pure, so the CLI
(`scripts/scenario/analyse.ts`) and the `/scenario` page share it. `markdown.ts`
parses that markdown into plain data for React to render - never to an HTML
string, since scenario labels are user input. `crypto.ts` encrypts a published
scenario (see root CLAUDE.md). `astro.config.mjs` gives `lib/scenario/` its own
chunk so other pages do not download the report code.

## Utils Overview

Don't overlook these - they contain reusable logic:

| File         | Key exports                                                        |
| ------------ | ------------------------------------------------------------------ |
| borrowing.ts | `calculateMaxTermByAge()`, `calculateMortgageMetrics()` (LTV/LTI)  |
| chart.ts     | `formatChartCurrency()`, `formatChartCurrencyShort()`, `formatChartPercentage()`, `formatChartTerm()` (cents-based formatters for charts) |
| currency.ts  | `formatCurrency()`, `parseCurrency()`, `formatCurrencyShort()`, `formatCurrencyFromCents()` |
| date.ts      | `DATE_LOCALE`, `SHORT_MONTH_NAMES`, `formatShortMonthYear()`, `formatMonthYearShort()`, `formatMonthYear()`, `addMonthsToDateString()` |
| fees.ts      | `calculateStampDuty()` (tiered Irish rates: 1%/2%/6%)              |
| path.ts      | `getPath()` - handles base path for dev vs production              |

## Stores Overview

| File                              | Purpose                                              |
| --------------------------------- | ---------------------------------------------------- |
| rates-form.ts                     | Form inputs (property, mortgage, term) → computed values (LTV, deposit) |
| validation.ts                     | Form validity and error messages (all computed, no atoms) |
| custom-rates.ts                   | User-created rates with localStorage persistence     |
| custom-perks.ts                   | User-created perks with localStorage persistence     |
| breakeven.ts                      | Rent vs Buy, Remortgage, and Cashback breakeven result state |
| persistence.ts                    | Generic localStorage persistence utilities           |
| simulate/simulate-state.ts        | Simulation inputs and rate periods                   |
| simulate/simulate-calculations.ts | Computed stores (uses pure functions from mortgage/simulation.ts) |
| simulate/simulate-chart.ts        | Chart display state (year range, view options)       |
| simulate/simulate-compare.ts      | Compare state (selected IDs, display start date)     |
| simulate/simulate-compare-calculations.ts | Computed comparison data and metrics        |
| rates/rates-history.ts            | History data loading and query functions (reconstructRatesAtDate, getRateTimeSeries) |
| rates/rates-history-filters.ts    | Filter state for history views (tabs, date range, lender selection) |
| rates/rates-history-data.ts       | Computed history data for UI components              |

## Adding New Logic

1. **Pure calculation?** → mortgage/ or utils/
2. **Data transformation?** → utils/
3. **Reactive state?** → stores/
4. **Validation schema?** → schemas/
5. **Fixed config value?** → constants/

## Testing

Unit tests live in `__tests__/` directories alongside source files. Run with `bun run test:unit`.

### Test File Locations

| Directory             | What's tested                                            |
|-----------------------|----------------------------------------------------------|
| mortgage/__tests__/   | payments, aprc, breakeven, overpayments, simulation, running-costs, purchase-costs, overpayment-strategy, strategy, payoff-options, equity, secondary-loan, reserve, household-split |
| utils/__tests__/      | currency, date, term, fees, borrowing, cn, path          |
| share/__tests__/      | URL compression (common, custom-rates, custom-perks)     |
| stores/simulate/__tests__/ | simulate-compare validation and state                |

### Testing Patterns

- **Roundtrip tests**: For compression functions, test compress → decompress preserves data
- **Boundary tests**: Test edge values (0%, 100% LTV, min/max terms)
- **Precision tests**: Financial calculations should use `toBeCloseTo()` for floating point
- **Type preservation**: Verify booleans, nulls, numbers survive serialization

### Gotchas

- `formatCurrencyInput()` strips decimals - "100.50" becomes "€10,050" (treats `.` as thousands separator)
- `parseCurrency()` with multiple decimals stops at second decimal - "1.234.567" parses as 1.234
- Computed Nanostores (`computed()`) are harder to unit test without mocking the atom dependencies
- Browser-dependent functions (using `window.location`) require mocking or skip in unit tests
