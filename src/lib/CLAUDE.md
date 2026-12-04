# src/lib

Business logic layer. Components should be thin - move pure JS functions here.

## Directory Guide

| Directory    | What goes here                                                           |
| ------------ | ------------------------------------------------------------------------ |
| mortgage/    | Financial math: amortisation, overpayment strategy, payoff options, reserve, running and purchase costs, equity, secondary loans, household split |
| plan/        | The household's plan: loan facts, position today, plan simulation, strategies, wording |
| scenario/    | Scenario report: builder, markdown parser, loader, encryption, formatting |
| schemas/     | Zod validation schemas (source of truth for types) - `scenario.ts`, `plan.ts` |
| constants/   | Fixed config (BER ratings, site name, locale, nav)                       |
| storage/     | localStorage persistence (scenario, plan settings, theme) and change events |
| utils/       | Pure helpers (currency, date, stamp duty, class names, base path)        |

React hooks live in `src/hooks/`: `useStoredValue` (a storage key, live across
islands and tabs), `useStoredScenario`/`storeScenario`, `usePlanSettings`, and
`useIsDesktop` (used by `ui/data-table`).

### The Plan (`plan/`)

Pure and built on `amortise()`. "Today" is always a parameter.

| File            | Key exports |
| --------------- | ----------- |
| `facts.ts`      | `getMortgageFacts(scenario)`, `loanInput(facts, rateAfterFix?)`, `getPositionToday(facts, today)`, `planStartMonth()`, `dateForMonth()`, `describeMonth()`, `monthlyHouseCost()`, `allowanceIsNil()`; shared with the report: `pickBaseProduct()`, `loanForPrice()`, `toProductLike()`, `describeAllowance()` |
| `simulate.ts`   | `simulatePlan(facts, settings, today)`, `assessLtvTarget()`, `houseValueAt()` |
| `strategies.ts` | `compareStrategies(facts, base, budget, today)`, `budgetFromSettings()` |
| `settings.ts`   | `defaultPlanSettings(scenario, facts)`, `deployableReserve()`, `mergePlanSettings()` (validated merge), `samePlanSettings()` |
| `sensitivity.ts`| `planSensitivity(facts, settings, today, step)`: +step a month saved, overpaid during or after the fix, against the plan |
| `refix.ts`      | `refixTiming()`, `ltvTargetProgress()`, `ltvByHouseGrowth()`, `compareRefixRates()`, `compareLumpSumEffects()`, `ltvTargetWorth()` |
| `spare-money.ts`| `compareSpareMoney()` (overpay vs pension vs fund), `reserveHoldingCost()`, `oneOffIncomeEffects()` |
| `describe.ts`   | `describePlanSteps()`, `describeLtvTarget()`, `balanceChartPoints()` |
| `dates.ts`      | `YearMonth`, `parseYearMonth()`, `addMonths()`, `formatYearMonth()`, `formatDuration()` |

Gotchas:

- Mortgage month N ends N calendar months after `drawdownDate`, so month 0 is
  drawdown and a 4-year fix drawn in 2026-12 ends in 2030-12. Without a
  drawdown date the plan starts at month 0 and dates read "year N".
- `simulatePlan()` starts from today: months already repaid take no
  overpayment, and savings accrue only over the fix still to run. Once the fix
  has ended the lump sum lands now. A fix as long as the term counts as no fix.
- The lump sum lands in the month after the fix (`refixMonth + 1`), as in the
  report's payoff plans. "Balance after the lump sum" is the balance at the
  end of the fix less the lump sum.
- Overpayment during the fix is capped by the allowance; what it turns away
  stays as cash and joins the default lump sum (`lumpSum: null`).
- `lumpSumEffect: "reducePayment"` re-amortises the reduced balance over the
  remaining term (as a new fix to the same end date would); monthly
  overpayments after it still shorten the term. `amortise()`'s own `effect`
  applies to every overpayment, so it is not used for this.
- `rateAtTarget` replaces `rateAfterFix` when the plan reaches the LTV target
  at the refix. The baseline gets it only if it reaches the target unaided, so
  `interestSaved` includes the rate won. Switching costs are not modelled.
- `compareStrategies()` lists strategies simplest first and drops any that
  comes out as the same plan as an earlier one (same settings, or the same
  payoff, interest, lump sum, cash kept and overpayments), so with nothing to
  overpay after the fix "Lump sum, then overpay" folds into "Save, then one
  lump sum". "Do nothing" always stays.
- Everything in `sensitivity.ts`, `refix.ts` and `spare-money.ts` is a
  variation on `simulatePlan()`, so its figures agree with the plan shown
  elsewhere. Extra money is always put in: with a set `lumpSum`, the lever or
  one-off income raises the lump sum too, or it would sit as cash and show
  no effect.
- `compareRefixRates()` turns `rateAtTarget` off, so each row is the plan at
  that rate and nothing else; the plan itself may be using the target rate.
- `ltvTargetWorth()` claims nothing without `rateAtTarget`. With it, it runs
  the same target-reaching lump sum at both rates, so the saving is the rate
  alone, not the extra money. The lump sum is rounded up to the euro so it
  does not fall a cent short of the target.
- Under `reduceTerm` a higher refix rate raises the repayment and overpayments
  ride on top of it, so a higher rate can end the mortgage sooner while
  costing more interest. The rate table says so when it happens.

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
(`scripts/scenario/analyse.ts`) and the report page share it. `parse.ts`
validates scenario JSON without building the report; `load.ts` does both.
`published.ts` is build-time only (see root CLAUDE.md). `markdown.ts`
parses that markdown into plain data for React to render - never to an HTML
string, since scenario labels are user input. `crypto.ts` encrypts a published
scenario at build time (see root CLAUDE.md). `astro.config.mjs` gives
the report builder its own chunk.

## Utils Overview

| File         | Key exports                                                        |
| ------------ | ------------------------------------------------------------------ |
| currency.ts  | `formatCurrency()`, `parseCurrency()`, `formatCurrencyShort()`, `formatCurrencyFromCents()`, `formatNumber()`, `parseNumberInput()`/`formatNumberInput()` (planner fields) |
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
| plan/__tests__/       | facts, dates, simulate, strategies, settings, describe, sensitivity, refix, spare-money (inline fixtures in `fixtures.ts`, plus `scenarios/example.json`) |
| scenario/__tests__/   | crypto, markdown (driven by `scenarios/example.json`)    |
| utils/__tests__/      | currency, date, fees, cn, path                           |
| constants/__tests__/  | ber                                                      |
| storage/__tests__/    | theme, plan                                              |

### Testing Patterns

- **Boundary tests**: Test edge values (0%, 100% LTV, min/max terms)
- **Precision tests**: Financial calculations should use `toBeCloseTo()` for floating point
- Fixtures use `scenarios/example.json` or inline fictional figures, never real data

### Gotchas

- `formatCurrencyInput()` strips decimals - "100.50" becomes "€10,050" (treats `.` as thousands separator)
- `parseCurrency()` with multiple decimals stops at second decimal - "1.234.567" parses as 1.234
- Browser-dependent functions (using `window.location`) require mocking or skip in unit tests
- Plan settings in storage are `{ v, settings }`; bump `VERSION` in `storage/plan.ts` when `PlanSettingsSchema` changes shape, or validation quietly drops old settings to the defaults anyway
