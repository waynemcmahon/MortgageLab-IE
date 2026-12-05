import { type ReactNode, useDeferredValue, useMemo, useState } from "react";
import { NumberField } from "@/components/plan/fields";
import { MortgagePage } from "@/components/plan/MortgagePage";
import {
    Callout,
    FactList,
    PageHeader,
    Section,
} from "@/components/plan/parts";
import { type PlanState, usePlan } from "@/hooks/use-plan";
import { formatDuration } from "@/lib/plan/dates";
import { describeMonth, type MortgageFacts } from "@/lib/plan/facts";
import {
    compareSpareMoney,
    oneOffIncomeEffects,
    reserveHoldingCost,
} from "@/lib/plan/spare-money";
import { euro, percent } from "@/lib/scenario/format";
import type { PayoffOptions, Scenario } from "@/lib/schemas/scenario";

function Figure({
    label,
    value,
    detail,
}: {
    label: string;
    value: string;
    detail?: string;
}) {
    return (
        <div>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-lg font-semibold tracking-tight tabular-nums">
                {value}
            </dd>
            {detail && (
                <dd className="text-xs text-muted-foreground">{detail}</dd>
            )}
        </div>
    );
}

function Option({ title, children }: { title: string; children: ReactNode }) {
    return (
        <li
            aria-label={title}
            className="flex flex-col gap-3 rounded-xl border p-4"
        >
            <h3 className="font-medium">{title}</h3>
            {children}
        </li>
    );
}

function SpareMonthly({
    facts,
    plan,
    payoff,
}: {
    facts: MortgageFacts;
    plan: PlanState;
    payoff: PayoffOptions;
}) {
    const [monthlyAmount, setMonthlyAmount] = useState(
        () => payoff.investing?.monthlyAmount ?? 100,
    );
    const [years, setYears] = useState(
        () => payoff.pension?.years ?? payoff.investing?.years ?? 20,
    );
    const inputs = useDeferredValue({ monthlyAmount, years });
    const comparison = useMemo(
        () =>
            compareSpareMoney({
                facts,
                settings: plan.settings,
                today: plan.today,
                payoff,
                ...inputs,
            }),
        [facts, plan.settings, plan.today, payoff, inputs],
    );
    const { mortgage, pension, investing, mortgageRate } = comparison;
    const hasFix = facts.fixedMonths > 0;

    return (
        <Section
            title="A spare amount each month"
            description={`Into the mortgage${hasFix ? " after the fix" : ""}, a pension, or a fund. The same money each way, over the same years.`}
        >
            <div className="space-y-6">
                <div className="flex flex-wrap gap-6">
                    <NumberField
                        label="Spare each month"
                        hint="Over and above what the plan already uses."
                        unit="euro"
                        value={monthlyAmount}
                        min={1}
                        onChange={setMonthlyAmount}
                        slider={{ min: 25, max: 1_000, step: 25 }}
                        className="min-w-64 flex-1"
                    />
                    <NumberField
                        label="Over how many years"
                        hint="How long the money is left to grow."
                        unit="years"
                        value={years}
                        min={1}
                        max={50}
                        onChange={(next) => setYears(Math.round(next))}
                        slider={{ min: 5, max: 35, step: 1 }}
                        className="min-w-64 flex-1"
                    />
                </div>
                <ul className="grid gap-4 lg:grid-cols-3">
                    <Option title="Overpay the mortgage">
                        <dl className="space-y-3">
                            <Figure
                                label="Interest saved"
                                value={euro(mortgage.interestSaved)}
                                detail={`on top of the plan, at ${percent(mortgageRate)}`}
                            />
                            <Figure
                                label="Mortgage-free"
                                value={describeMonth(
                                    facts,
                                    mortgage.payoffMonth,
                                )}
                                detail={
                                    mortgage.monthsSaved > 0
                                        ? `${formatDuration(mortgage.monthsSaved)} sooner than the plan`
                                        : "no sooner than the plan"
                                }
                            />
                            <Figure
                                label={`Worth after ${inputs.years} years`}
                                value={euro(mortgage.value)}
                                detail="the money plus the interest it cancels: certain, and tax-free"
                            />
                        </dl>
                    </Option>
                    {pension && (
                        <Option title="Pay into a pension">
                            <dl className="space-y-3">
                                <Figure
                                    label="Goes in, after tax relief"
                                    value={`${euro(pension.grossPensionContribution)} a month`}
                                />
                                <Figure
                                    label={`Worth after ${inputs.years} years`}
                                    value={euro(pension.pensionValueNet)}
                                    detail={`at ${percent(payoff.pension?.expectedReturnPercent, 1)} a year, after tax on drawing it`}
                                />
                                <Figure
                                    label="Against overpaying"
                                    value={
                                        pension.pensionWins
                                            ? `${euro(pension.advantage)} ahead`
                                            : `${euro(-pension.advantage)} behind`
                                    }
                                    detail={
                                        pension.breakevenReturnPercent !==
                                        undefined
                                            ? `level at ${percent(pension.breakevenReturnPercent)} a year`
                                            : "behind at any return tried"
                                    }
                                />
                            </dl>
                        </Option>
                    )}
                    {investing && (
                        <Option title="Invest in a fund">
                            <table className="w-full text-sm tabular-nums">
                                <caption className="sr-only">
                                    A fund after exit tax, by annual return
                                </caption>
                                <thead className="text-left text-xs text-muted-foreground">
                                    <tr>
                                        <th
                                            scope="col"
                                            className="pb-1 font-normal"
                                        >
                                            Return
                                        </th>
                                        <th
                                            scope="col"
                                            className="pb-1 text-right font-normal"
                                        >
                                            After tax
                                        </th>
                                        <th
                                            scope="col"
                                            className="pb-1 text-right font-normal"
                                        >
                                            Against overpaying
                                        </th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {investing.outcomes.map((outcome) => (
                                        <tr
                                            key={outcome.annualReturnPercent}
                                            className="border-t"
                                        >
                                            <th
                                                scope="row"
                                                className="py-1.5 text-left font-normal"
                                            >
                                                {percent(
                                                    outcome.annualReturnPercent,
                                                    1,
                                                )}
                                            </th>
                                            <td className="py-1.5 text-right">
                                                {euro(outcome.netValue)}
                                            </td>
                                            <td className="py-1.5 text-right">
                                                {outcome.investingWins
                                                    ? `${euro(outcome.advantage)} ahead`
                                                    : `${euro(-outcome.advantage)} behind`}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            <p className="text-xs text-muted-foreground">
                                {investing.breakevenReturnPercent !== undefined
                                    ? `Has to return ${percent(investing.breakevenReturnPercent)} a year before tax to match overpaying.`
                                    : "Does not match overpaying at any return tried."}{" "}
                                Exit tax at{" "}
                                {percent(payoff.investing?.exitTaxPercent, 0)},
                                with a deemed disposal every{" "}
                                {payoff.investing?.deemedDisposalYears} years.
                            </p>
                        </Option>
                    )}
                </ul>
                <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
                    <li>Arithmetic, not advice.</li>
                    <li>
                        Overpaying earns the mortgage rate with certainty;
                        markets do not promise a return, and a run of bad years
                        does real damage.
                    </li>
                    {pension && (
                        <li>
                            Pension contribution limits by age, any employer
                            match, fund charges and the Standard Fund Threshold
                            are not modelled, and a pension is locked until
                            retirement age.
                        </li>
                    )}
                    <li>
                        These are uses of one budget, not things to do at once.
                    </li>
                </ul>
            </div>
        </Section>
    );
}

function HoldingCash({
    facts,
    plan,
    reserve,
}: {
    facts: MortgageFacts;
    plan: PlanState;
    reserve: NonNullable<PayoffOptions["reserve"]>;
}) {
    const [depositRate, setDepositRate] = useState(() =>
        Math.max(0, ...reserve.depositRates),
    );
    const holding = useMemo(
        () =>
            reserveHoldingCost({
                facts,
                settings: plan.settings,
                today: plan.today,
                depositRatePercent: depositRate,
                dirtPercent: reserve.dirtPercent,
            }),
        [facts, plan.settings, plan.today, depositRate, reserve.dirtPercent],
    );
    if (!holding) return null;
    const { cost } = holding;

    return (
        <Section
            title="Holding the cash during the fix"
            description={`The ${euro(holding.amount)} reserve, on deposit for the ${formatDuration(holding.months)} left on the fix.`}
        >
            <div className="space-y-4">
                {holding.canGoInDuringFix ? (
                    <Callout tone="info">
                        The fix lets some overpayment in, so part of this could
                        be cancelling interest at{" "}
                        {percent(holding.mortgageRate)} now. See the plan's
                        overpayment during the fix.
                    </Callout>
                ) : (
                    <Callout tone="info">
                        The fix takes no overpayments, so the cash for the lump
                        sum has to sit somewhere until it ends. The question is
                        only where.
                    </Callout>
                )}
                <NumberField
                    label="Deposit rate"
                    hint={`Before ${percent(reserve.dirtPercent, 0)} DIRT.`}
                    unit="percent"
                    value={depositRate}
                    max={20}
                    onChange={setDepositRate}
                    slider={{ min: 0, max: 6, step: 0.1 }}
                />
                <FactList
                    rows={[
                        {
                            label: "Deposit interest, after tax",
                            value: euro(cost.depositInterestNet),
                        },
                        {
                            label: "Mortgage interest it would have cancelled",
                            value: euro(cost.mortgageInterestForgone),
                            detail: `at the ${percent(holding.mortgageRate)} fixed rate`,
                        },
                        {
                            label:
                                cost.netCost >= 0
                                    ? "Cost of holding it"
                                    : "Gain from holding it",
                            value: euro(Math.abs(cost.netCost)),
                        },
                    ]}
                />
                <p className="text-sm text-muted-foreground">
                    A deposit has to pay {percent(holding.breakevenRate)} before
                    tax to match the mortgage rate.
                    {!holding.canGoInDuringFix &&
                        " Since the money cannot go in yet, the best available deposit rate is what matters."}
                </p>
            </div>
        </Section>
    );
}

function OneOffIncome({
    facts,
    plan,
    income,
}: {
    facts: MortgageFacts;
    plan: PlanState;
    income: NonNullable<PayoffOptions["oneOffIncome"]>;
}) {
    const { joinsLumpSum, effects } = useMemo(
        () =>
            oneOffIncomeEffects({
                facts,
                settings: plan.settings,
                today: plan.today,
                income,
            }),
        [facts, plan.settings, plan.today, income],
    );

    return (
        <Section
            title={`One-off income: ${income.label}`}
            description={`Taxed at ${percent(income.marginalTaxPercent, 0)}, arriving in ${describeMonth(facts, income.atMonth)}.${joinsLumpSum ? " It joins the lump sum when the fix ends." : " It arrives after the fix, so it is not part of the lump sum."}`}
        >
            <div className="relative overflow-x-auto rounded-md border">
                <table className="w-full min-w-[28rem] text-sm tabular-nums">
                    <caption className="sr-only">
                        One-off income after tax
                    </caption>
                    <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                        <tr>
                            <th scope="col" className="px-3 py-2 font-medium">
                                Before tax
                            </th>
                            <th
                                scope="col"
                                className="px-3 py-2 text-right font-medium"
                            >
                                After tax
                            </th>
                            {joinsLumpSum && (
                                <>
                                    <th
                                        scope="col"
                                        className="px-3 py-2 text-right font-medium"
                                    >
                                        Interest saved
                                    </th>
                                    <th
                                        scope="col"
                                        className="px-3 py-2 text-right font-medium"
                                    >
                                        Sooner by
                                    </th>
                                </>
                            )}
                        </tr>
                    </thead>
                    <tbody>
                        {effects.map((effect) => (
                            <tr key={effect.gross} className="border-t">
                                <th
                                    scope="row"
                                    className="px-3 py-2 text-left font-normal"
                                >
                                    {euro(effect.gross)}
                                </th>
                                <td className="px-3 py-2 text-right">
                                    {euro(effect.net)}
                                </td>
                                {joinsLumpSum && (
                                    <>
                                        <td className="px-3 py-2 text-right">
                                            {euro(effect.interestSaved)}
                                        </td>
                                        <td className="px-3 py-2 text-right">
                                            {formatDuration(
                                                effect.monthsSaved ?? 0,
                                            )}
                                        </td>
                                    </>
                                )}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </Section>
    );
}

function SavingsPlanner({
    scenario,
    facts,
}: {
    scenario: Scenario;
    facts: MortgageFacts;
}) {
    const plan = usePlan(scenario, facts);
    const { payoff } = scenario;

    return (
        <div className="space-y-6">
            <PageHeader
                title="Spare money"
                description="Where a spare amount does most, and what the cash waiting for the lump sum costs. Worked on the plan as it stands."
            />
            <SpareMonthly facts={facts} plan={plan} payoff={payoff} />
            {payoff.reserve && (
                <HoldingCash
                    facts={facts}
                    plan={plan}
                    reserve={payoff.reserve}
                />
            )}
            {payoff.oneOffIncome && (
                <OneOffIncome
                    facts={facts}
                    plan={plan}
                    income={payoff.oneOffIncome}
                />
            )}
        </div>
    );
}

/** The `/savings` page: where spare money is best put. */
export function Savings() {
    return (
        <MortgagePage title="Spare money">
            {(scenario, facts) => (
                <SavingsPlanner scenario={scenario} facts={facts} />
            )}
        </MortgagePage>
    );
}
