# src/lib

Business logic layer. Components should be thin - move pure JS functions here.

## Directory Guide

| Directory    | What goes here                                                           |
| ------------ | ------------------------------------------------------------------------ |
| mortgage/    | Financial math: amortisation, overpayment strategy, payoff options, reserve, running and purchase costs, equity, secondary loans, household split |
| scenario/    | Scenario report: builder, markdown parser, loader, encryption, formatting |
| schemas/     | Zod validation schemas (source of truth for types) - `scenario.ts`       |
| constants/   | Fixed config (BER ratings, site name, locale)                            |
| storage/     | localStorage persistence (scenario, theme)                               |
| utils/       | Pure helpers (currency, date, stamp duty, class names, base path)        |

React hooks live in `src/hooks/` (`useIsDesktop`, used by `ui/data-table`).

### Scenario Analysis Modules

Nine modules support whole-purchase analysis, driven by a scenario file
(`schemas/scenario.ts`). They are **unit-agnostic**: pass euros and you get
euros back. Rates are percentages, so `3.6` means 3.6%. `calculations.ts`
holds the shared `calculateMonthlyPayment()`.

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
  calendar years. (The upstream simulator's allowance code used calendar years;
  do not port figures between the two models.)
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
  unused months buy nothing toward a lump sum. The upstream lender data
  recorded BOI's fixed-rate allowance as payment-based (10% of the monthly
  payment or €65, whichever is greater) - check the loan offer before taking a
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
(`scripts/scenario/analyse.ts`) and the home page share it. `markdown.ts`
parses that markdown into plain data for React to render - never to an HTML
string, since scenario labels are user input. `crypto.ts` encrypts a published
scenario at build time (see root CLAUDE.md). `astro.config.mjs` gives
`lib/scenario/` its own chunk.

## Utils Overview

| File         | Key exports                                                        |
| ------------ | ------------------------------------------------------------------ |
| currency.ts  | `formatCurrency()`, `parseCurrency()`, `formatCurrencyShort()`, `formatCurrencyFromCents()`, `formatNumber()` |
| date.ts      | `SHORT_MONTH_NAMES`, `formatDateOnly()`, `formatShortMonthYear()`, `formatMonthYearShort()`, `formatMonthYear()`, `addMonthsToDateString()` |
| fees.ts      | `calculateStampDuty()` (tiered Irish rates: 1%/2%/6%)              |
| cn.ts        | `cn()` - Tailwind class merging for the UI kit                     |
| path.ts      | `getPath()` - handles base path for dev vs production              |

`currency.ts` has cents-based helpers left over from upstream (which stored
currency ×100). The scenario modules work in euros; do not mix the two.

## Adding New Logic

1. **Pure calculation?** → mortgage/ or utils/
2. **Data transformation?** → utils/
3. **Validation schema?** → schemas/
4. **Fixed config value?** → constants/

## Testing

Unit tests live in `__tests__/` directories alongside source files. Run with `bun run test:unit`.

| Directory             | What's tested                                            |
|-----------------------|----------------------------------------------------------|
| mortgage/__tests__/   | calculations, running-costs, purchase-costs, overpayment-strategy, strategy, payoff-options, equity, secondary-loan, reserve, household-split |
| scenario/__tests__/   | crypto, markdown (driven by `scenarios/example.json`)    |
| utils/__tests__/      | currency, date, fees, cn, path                           |
| constants/__tests__/  | ber                                                      |
| storage/__tests__/    | theme                                                    |

### Testing Patterns

- **Boundary tests**: Test edge values (0%, 100% LTV, min/max terms)
- **Precision tests**: Financial calculations should use `toBeCloseTo()` for floating point
- Fixtures use `scenarios/example.json` or inline fictional figures, never real data

### Gotchas

- `formatCurrencyInput()` strips decimals - "100.50" becomes "€10,050" (treats `.` as thousands separator)
- `parseCurrency()` with multiple decimals stops at second decimal - "1.234.567" parses as 1.234
- Browser-dependent functions (using `window.location`) require mocking or skip in unit tests
