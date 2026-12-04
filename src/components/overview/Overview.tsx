import { CircleAlert, CircleCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { useScenario } from "@/components/scenario/ScenarioGate";
import { usePlanSettings } from "@/hooks/use-plan-settings";
import { formatDuration } from "@/lib/plan/dates";
import {
    balanceChartPoints,
    describeLtvTarget,
    describePlanSteps,
} from "@/lib/plan/describe";
import {
    describeAllowance,
    describeMonth,
    getPositionToday,
    type MortgageFacts,
    monthlyHouseCost,
    type PositionToday,
} from "@/lib/plan/facts";
import { simulatePlan } from "@/lib/plan/simulate";
import { euro, euroPrecise, percent } from "@/lib/scenario/format";
import type { Scenario } from "@/lib/schemas/scenario";
import { BalanceChart } from "./BalanceChart";
import { FactList, Section, Stat } from "./parts";

function NoMortgage({ label }: { label: string }) {
    return (
        <div className="space-y-2">
            <h1 className="text-2xl font-bold tracking-tight">{label}</h1>
            <p className="text-muted-foreground">
                This scenario has no mortgage product, so there is no loan to
                show. Add one under <code>products</code>.
            </p>
        </div>
    );
}

function TodaySection({
    facts,
    position,
}: {
    facts: MortgageFacts;
    position: PositionToday;
}) {
    if (position.status === "undated") {
        return (
            <Section title="Where we are today">
                <p className="text-sm text-muted-foreground">
                    Add the month the loan was drawn down (
                    <code>borrowing.drawdownDate</code>, as YYYY-MM) to the
                    scenario to see the balance today and real dates.
                </p>
            </Section>
        );
    }
    if (position.status === "not-drawn") {
        return (
            <Section title="Where we are today">
                <p className="text-sm">
                    The loan is drawn down in {describeMonth(facts, 0)}, in{" "}
                    {formatDuration(position.monthsUntilDrawdown)}. Nothing has
                    been repaid yet.
                </p>
            </Section>
        );
    }

    return (
        <Section
            title="Where we are today"
            description={`${formatDuration(position.monthsElapsed)} in, on the scheduled repayments. Overpayments already made are not counted.`}
        >
            <FactList
                rows={[
                    { label: "Owed", value: euro(position.balance) },
                    {
                        label: "Capital repaid",
                        value: euro(position.capitalRepaid),
                    },
                    {
                        label: "Interest paid",
                        value: euro(position.interestPaid),
                    },
                    {
                        label: "Loan to value",
                        value: percent(position.ltvPercent, 1),
                        detail: "of the purchase price",
                    },
                    {
                        label: "Left on the term",
                        value: formatDuration(position.monthsLeftOnTerm),
                    },
                ]}
            />
        </Section>
    );
}

function Dashboard({
    scenario,
    facts,
}: {
    scenario: Scenario;
    facts: MortgageFacts;
}) {
    const [today] = useState(() => new Date());
    const { settings, isDefault } = usePlanSettings(scenario, facts);
    const position = useMemo(
        () => getPositionToday(facts, today),
        [facts, today],
    );
    const plan = useMemo(
        () => simulatePlan(facts, settings, today),
        [facts, settings, today],
    );
    const chart = useMemo(() => balanceChartPoints(facts, plan), [facts, plan]);
    const target = describeLtvTarget(plan);
    const steps = describePlanSteps(facts, settings, plan);
    const houseCost = monthlyHouseCost(
        facts.scheduledPayment,
        scenario.runningCosts,
    );
    const hasFix = facts.fixedMonths > 0;
    const repaying =
        position.status === "repaying" || position.status === "repaid";
    const termEnd = describeMonth(facts, facts.termMonths);

    return (
        <div className="space-y-6">
            <header className="space-y-1">
                <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                    {scenario.property.label}
                </h1>
                <p className="text-muted-foreground">
                    {facts.lender} · {facts.productName} ·{" "}
                    {euro(facts.principal)} over{" "}
                    {formatDuration(facts.termMonths)}
                </p>
            </header>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat
                    label={repaying ? "Owed today" : "Borrowed"}
                    value={euro(repaying ? position.balance : facts.principal)}
                    detail={`of ${euro(facts.principal)} borrowed`}
                />
                <Stat
                    label="Monthly repayment"
                    value={euroPrecise(facts.scheduledPayment)}
                    detail={`at ${percent(facts.rate)}${hasFix ? " fixed" : ""}`}
                />
                {hasFix ? (
                    <Stat
                        label="Fix ends"
                        value={describeMonth(facts, facts.fixedMonths)}
                        detail={
                            position.status === "repaying"
                                ? position.monthsLeftOnFix > 0
                                    ? `${formatDuration(position.monthsLeftOnFix)} to go`
                                    : "Already ended"
                                : `after ${formatDuration(facts.fixedMonths)}`
                        }
                    />
                ) : (
                    <Stat
                        label="Rate"
                        value={percent(facts.rate)}
                        detail="variable"
                    />
                )}
                <Stat
                    label={
                        repaying ? "Loan to value" : "Loan to value at drawdown"
                    }
                    value={percent(
                        repaying
                            ? position.ltvPercent
                            : facts.ltvAtDrawdownPercent,
                        1,
                    )}
                    detail={
                        facts.switchingLtvPercent !== null
                            ? `aiming for ${facts.switchingLtvPercent}% at the refix`
                            : "of the purchase price"
                    }
                />
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
                <Section title="The loan">
                    <FactList
                        rows={[
                            {
                                label: "Lender",
                                value: facts.lender,
                                detail: facts.productName,
                            },
                            {
                                label: "Borrowed",
                                value: euro(facts.principal),
                                detail: `on a ${euro(facts.propertyPrice)} purchase`,
                            },
                            {
                                label: "Rate",
                                value: hasFix
                                    ? `${percent(facts.rate)} fixed`
                                    : `${percent(facts.rate)} variable`,
                                detail: hasFix
                                    ? `then ${percent(facts.followOnRate)} assumed`
                                    : undefined,
                            },
                            {
                                label: "Monthly repayment",
                                value: euroPrecise(facts.scheduledPayment),
                                detail:
                                    facts.quotedMonthlyPayment !== undefined
                                        ? `${euroPrecise(facts.quotedMonthlyPayment)} on the loan offer`
                                        : undefined,
                            },
                            {
                                label: "Loan to value",
                                value: percent(facts.ltvAtDrawdownPercent, 1),
                                detail: "at drawdown",
                            },
                            ...(hasFix
                                ? [
                                      {
                                          label: "Fix ends",
                                          value: describeMonth(
                                              facts,
                                              facts.fixedMonths,
                                          ),
                                          detail: `${formatDuration(facts.fixedMonths)} fixed`,
                                      },
                                      {
                                          label: "Fee-free overpayment",
                                          value: describeAllowance(
                                              facts.allowance,
                                          ),
                                          detail: "during the fix",
                                      },
                                  ]
                                : []),
                            {
                                label: "Scheduled end",
                                value: termEnd,
                                detail: `after ${formatDuration(facts.termMonths)}`,
                            },
                        ]}
                    />
                </Section>

                <TodaySection facts={facts} position={position} />

                <Section
                    title="The plan at a glance"
                    description={
                        isDefault
                            ? "The plan as the scenario sets it out."
                            : "The plan as saved in this browser."
                    }
                    className="lg:col-span-2"
                >
                    <div className="space-y-6">
                        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                            <Stat
                                label={
                                    hasFix
                                        ? "Lump sum at the refix"
                                        : "Lump sum now"
                                }
                                value={euro(plan.lumpSumApplied)}
                                detail={
                                    hasFix
                                        ? describeMonth(facts, plan.refixMonth)
                                        : undefined
                                }
                            />
                            <Stat
                                label="Mortgage-free"
                                value={describeMonth(facts, plan.payoffMonth)}
                                detail={`instead of ${describeMonth(facts, plan.baselinePayoffMonth)}`}
                            />
                            <Stat
                                label="Interest saved"
                                value={euro(plan.interestSaved)}
                                detail={`${euro(plan.totalInterest)} paid in all`}
                            />
                            <Stat
                                label={
                                    hasFix
                                        ? "LTV at the refix"
                                        : "LTV after the lump sum"
                                }
                                value={percent(plan.ltvAtRefixAfter, 1)}
                                detail={`on ${euro(plan.houseValueAtRefix)}`}
                            />
                        </div>

                        {target && (
                            <p className="flex items-start gap-2 rounded-md border bg-muted/40 p-3 text-sm">
                                {target.reached ? (
                                    <CircleCheck
                                        className="mt-0.5 size-4 shrink-0 text-primary"
                                        aria-hidden
                                    />
                                ) : (
                                    <CircleAlert
                                        className="mt-0.5 size-4 shrink-0 text-destructive"
                                        aria-hidden
                                    />
                                )}
                                <span>
                                    {target.text}
                                    {plan.rateAfterFix !==
                                        settings.rateAfterFix &&
                                        ` Assumed rate after the fix: ${percent(plan.rateAfterFix)} rather than ${percent(settings.rateAfterFix)}.`}
                                </span>
                            </p>
                        )}

                        <ol className="list-decimal space-y-1 pl-5 text-sm">
                            {steps.map((step) => (
                                <li key={step}>{step}</li>
                            ))}
                        </ol>

                        <BalanceChart
                            points={chart.points}
                            refixLabel={chart.refixLabel}
                        />
                    </div>
                </Section>

                {houseCost.lines.length > 0 && (
                    <Section
                        title="Monthly cost of the house"
                        description={
                            houseCost.hasEstimates
                                ? "Items marked estimate are not yet from a bill or policy."
                                : undefined
                        }
                    >
                        <table className="w-full text-sm">
                            <caption className="sr-only">
                                Monthly cost of the house
                            </caption>
                            <tbody className="tabular-nums">
                                <tr>
                                    <th
                                        scope="row"
                                        className="py-1.5 text-left font-normal text-muted-foreground"
                                    >
                                        Mortgage repayment
                                    </th>
                                    <td className="py-1.5 text-right">
                                        {euro(houseCost.payment)}
                                    </td>
                                </tr>
                                {houseCost.lines.map((line) => (
                                    <tr key={line.id} className="border-t">
                                        <th
                                            scope="row"
                                            className="py-1.5 text-left font-normal text-muted-foreground"
                                        >
                                            {line.label}
                                            {!line.confirmed && (
                                                <span className="ml-2 rounded border border-dashed px-1.5 py-0.5 text-xs">
                                                    estimate
                                                </span>
                                            )}
                                        </th>
                                        <td className="py-1.5 text-right">
                                            {euro(line.monthly)}
                                        </td>
                                    </tr>
                                ))}
                                <tr className="border-t-2 font-semibold">
                                    <th scope="row" className="py-2 text-left">
                                        Each month
                                    </th>
                                    <td className="py-2 text-right">
                                        {euro(houseCost.total)}
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                        {hasFix && plan.paymentAfterRefix > 0 && (
                            <p className="mt-3 text-xs text-muted-foreground">
                                After the fix the repayment is{" "}
                                {euro(plan.paymentAfterRefix)} on the plan, at{" "}
                                {percent(plan.rateAfterFix)}.
                            </p>
                        )}
                    </Section>
                )}

                {scenario.openQuestions.length > 0 && (
                    <Section title="Still to confirm">
                        <ul className="list-disc space-y-1.5 pl-5 text-sm">
                            {scenario.openQuestions.map((question) => (
                                <li key={question}>{question}</li>
                            ))}
                        </ul>
                    </Section>
                )}
            </div>
        </div>
    );
}

/** The home page: this household's mortgage at a glance. */
export function Overview() {
    const { scenario, facts } = useScenario();
    if (!facts) return <NoMortgage label={scenario.property.label} />;
    return <Dashboard scenario={scenario} facts={facts} />;
}
