# Scenarios

A scenario file describes one property purchase end to end: price, borrowing,
cash, one-off costs, running costs and the products on the table. The analysis
script turns it into a report.

```bash
bun run scenario scenarios/my-house.local.json
```

## In the browser

The site's Overview (`/`) shows the loan and the plan; the planners (`/payoff`,
`/refix`, `/savings`, `/household`) change it and look at it from each side,
and the same report is on `/report`. Load a scenario file on any page and it is read and stored in
that browser only; nothing is uploaded.

To have a scenario already there when the site is deployed, set two variables
in the **host's build environment** (for example the Vercel project settings),
never in the repository:

| Variable            | Value                                   |
| ------------------- | --------------------------------------- |
| `SCENARIO_JSON`     | The scenario file's contents            |
| `SCENARIO_PASSWORD` | A long random password                  |

The build encrypts the scenario with the password (AES-256-GCM, PBKDF2) and
ships only the ciphertext; the page asks for the password and decrypts in the
browser. A static site cannot check a password, so the ciphertext is public and
the password's strength is the whole protection: use a long random one. With no
password set, nothing is published.

## Privacy

**Scenario files hold real salary, savings and address data. They must not be
committed.**

`.gitignore` covers the two paths that carry personal data:

| Pattern                 | What it holds                     |
| ----------------------- | --------------------------------- |
| `scenarios/*.local.json` | Your scenario files              |
| `scenarios/reports/`    | Generated reports                 |

So name your own files `<something>.local.json` — anything else in this
directory **will** be committed. Only `example.json`, which is fictional, is
tracked.

Check before you push:

```bash
git status --short scenarios/
```

## Writing a scenario

Copy `example.json` and edit it. The schema is
`src/lib/schemas/scenario.ts`; the script validates against it and reports
what is wrong rather than producing a misleading report.

All amounts are in **euros**. Rates are percentages, so `3.6` means 3.6%.

### Fields worth understanding

| Field                            | Why it matters                                                                 |
| -------------------------------- | ------------------------------------------------------------------------------ |
| `property.valuations`            | Lenders advance on the lower of price and valuation. List every plausible value — LTV targets move a lot between them. |
| `property.priceScenarios`        | Extra prices to run the whole analysis against.                                 |
| `borrowing.borrowingCap`         | The lender's hard limit. Above the price where this binds, every extra euro comes out of cash. |
| `borrowing.switchingLtvPercent`  | The LTV a new lender needs before it will refinance you. The overpayment target. |
| `borrowing.drawdownDate`         | `YYYY-MM`, the month the loan was drawn. Turns "year 4" into real dates and lets the Overview show the balance today. |
| `assumptions.switchTargetRate`   | The rate assumed after the fix once the plan reaches the switching LTV, so reaching it is worth something in the plan. Leave it out if reaching the LTV would not change the rate: the site then claims no saving from it. |
| `cash.minimumBuffer`             | Any plan that drops post-closing cash below this is reported as failed.         |
| `products[].overpaymentAllowance` | Fee-free overpayment per year. Getting this wrong changes the whole strategy — confirm it with the lender in writing. |
| `products[].available`           | Set `false` for lenders that have declined or won't lend on the property. They stay in the report as a reference point. |
| `postPurchaseWorks[].likelihood` | 0-1. Weights the expected-cost total; `1` counts as planned spend.               |
| `runningCosts[].inflationRate`   | Per-item annual inflation. Energy usually deserves a higher rate than the default. |
| `payoff.overpaymentLadder`       | Monthly overpayments to tabulate. Drives the pension comparison too.            |
| `payoff.plans`                   | Whole payoff plans for the report. The first also seeds the site's plan: its monthly amounts during the fix (where the allowance lets anything in) and after it. |
| `payoff.depositStrategies`       | Deposit sizes at one price — e.g. 80% LTV all-cash against 90% plus a later lump sum. |
| `payoff.lumpSum`                 | One amount, tested at several points in the term, to price the cost of waiting. |
| `payoff.pension`                 | Tax relief and expected return, for the overpay-or-pension comparison.          |
| `payoff.steppedOverpayment`      | An overpayment that changes part-way — a second income arriving, say.           |
| `borrowing.plannedLtvPercent`    | The LTV you are actually taking, when it is below the lender's limit. Sets the loan; `maxLtvPercent` stays the lender's limit for valuation maths. |
| `assumptions.refixRates`         | Absolute rates to rerun the post-fix term at. Clearer than shocks when the candidates are known. The refix page tabulates the plan at each. |
| `greenUpgrade.phases`            | A phased works plan, costed gross and net of grants.                            |
| `greenUpgrade.loan`              | A loan funding the works, shown alongside the mortgage as a combined outgoing.   |
| `equity.monthlySaving`           | Cash saved alongside, which adds to the deposit on a trade-up.                   |
| `property.contracted`            | Contracts signed and loan offer issued. Drops the sections that only matter while choosing a price or product. |
| `property.holdback`              | Money the solicitor holds at closing and releases back. Counts toward the reserve. |
| `borrowing.loanAmount`           | The loan as offered, when a loan offer fixes it. Overrides the LTV-derived figure. |
| `products[].quotedMonthlyPayment` | The repayment on the loan offer. The report checks the model reproduces it.      |
| `cash.emergencyFund`             | Set aside after closing and never counted as deployable.                         |
| `runningCosts[].confirmed`       | From a policy or bill rather than estimated. Estimates are marked in the report. |
| `payoff.balanceAtYears`          | Years at which to report the balance, capital repaid and interest paid.          |
| `payoff.reserve`                 | A cash reserve and the ways to use it. `amount` is also the plan's starting reserve. `allowanceCandidates` runs it under each possible overpayment allowance when the real one is unconfirmed. |
| `payoff.oneOffIncome`            | One-off income, taxed and put toward the mortgage.                               |
| `household`                      | Who pays what, and income changes to test the arrangement against.               |
| `equity`                         | House price growth rates and horizons, for equity and trade-up projections.     |

### Unknowns

Do not fill an unknown with a guess. For an unconfirmed overpayment allowance,
set the product's own allowance to the stricter candidate and list the
alternatives under `payoff.reserve.allowanceCandidates`; the report then shows
what the answer is worth instead of assuming it. Put everything else that is
unconfirmed in `openQuestions`.

### Ranges

`amount` is the low end and `amountHigh` the high end of a quoted range. The
report shows both, so a €8,000-€18,000 septic tank is carried as a range
rather than a single invented number.

## Section numbering

Sections are numbered from what actually renders, so a scenario that omits
`greenUpgrade` does not leave a gap. Cross-references name a section rather
than number it, since a contracted scenario drops several of the early ones.

## What the report answers

- Monthly cost and total repayable for every product, at each term and price
- Which fix length holds up best across the rate shocks in `assumptions`
- The overpayment needed to reach the switching LTV by year 3, 5 and 7, under
  every valuation, flagged when it breaches the fee-free allowance or the cash
  buffer
- Overpaying from month one versus holding cash first
- Payback on a BER upgrade, counting both the rate cut and the energy saving
- What switching at the target LTV is worth
- The price at which the cash buffer or the borrowing cap gives way

Add any of `payoff` or `equity` and the report gains further sections:

- Interest saved and term cut for a ladder of monthly overpayments, under each
  rate shock
- Borrowing less up front against borrowing more and keeping cash
- Shortening the term against lowering the payment
- What delaying a lump sum costs
- Overpaying against a pension contribution, after tax relief
- Equity and what a trade-up would actually fund
- The rate review at the end of a fix, at each candidate rate
- A capacity that steps up part-way through
- A phased energy upgrade, its grants, and a loan running beside the mortgage
- What a valuation below the agreed price costs in cash
- The loan as offered: balances year by year, checked against the loan offer
- A reserve: lump sum at the end of the fix, overpay during it, or spend it
- One-off income after tax
- The household split, as agreed and under changed incomes

Leave them out and those sections are skipped.

## The plan on the site

The Overview runs one plan for the household: save during the fix (or overpay,
where the allowance lets money in), pay a lump sum when the fix ends, then
overpay every month. It starts from the scenario (the reserve, the low end of
`cash.monthlySavingCapacity*`, the first of `payoff.plans`, the follow-on and
switch-target rates, `borrowing.switchingLtvPercent`) and is kept in the
browser once changed. Where the fix takes no overpayments (an allowance of
`{ "type": "flat", "amount": 0 }`) the planners hide the overpayment during the
fix and say why: everything saved waits for the lump sum. The Spare money page
shows only the sections the scenario has data for (`payoff.pension`,
`payoff.investing`, `payoff.reserve`, `payoff.oneOffIncome`), and the
Household page needs `household`. The house value at the refix defaults to the purchase
price with no growth; switching costs are not counted.
