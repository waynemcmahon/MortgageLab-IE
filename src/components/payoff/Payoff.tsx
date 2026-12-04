import { ArrowRight, RotateCcw } from "lucide-react";
import { type ReactNode, useDeferredValue, useMemo } from "react";
import { BalanceChart } from "@/components/plan/BalanceChart";
import { ChoiceField, NumberField } from "@/components/plan/fields";
import { LumpSumField } from "@/components/plan/LumpSumField";
import { MortgagePage } from "@/components/plan/MortgagePage";
import {
    Callout,
    FactList,
    PageHeader,
    Section,
    Stat,
} from "@/components/plan/parts";
import { Button } from "@/components/ui/button";
import { type PlanState, usePlan } from "@/hooks/use-plan";
import { formatDuration } from "@/lib/plan/dates";
import {
    balanceChartPoints,
    describeLtvTarget,
    describePlanSteps,
} from "@/lib/plan/describe";
import {
    allowanceIsNil,
    describeAllowance,
    describeMonth,
    type MortgageFacts,
} from "@/lib/plan/facts";
import { euro, euroPrecise, percent } from "@/lib/scenario/format";
import type { Scenario } from "@/lib/schemas/scenario";
import { getPath } from "@/lib/utils/path";
import { Sensitivity } from "./Sensitivity";
import { Strategies } from "./Strategies";

function ControlGroup({
    title,
    children,
}: {
    title: string;
    children: ReactNode;
}) {
    return (
        <div className="border-t pt-5 first:border-t-0 first:pt-0">
            <fieldset className="min-w-0 space-y-5">
                <legend className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    {title}
                </legend>
                {children}
            </fieldset>
        </div>
    );
}

function Controls({ facts, plan }: { facts: MortgageFacts; plan: PlanState }) {
    const { settings, defaults, result, update } = plan;
    const hasFix = facts.fixedMonths > 0;
    const fixLeft = result.savingMonths > 0;
    const nil = allowanceIsNil(facts.allowance);
    const monthsLeft = formatDuration(result.savingMonths);

    return (
        <div className="space-y-6">
            <ControlGroup title={fixLeft ? "During the fix" : "Now"}>
                <NumberField
                    label="Cash reserve now"
                    hint={
                        fixLeft
                            ? "Cash set aside for the mortgage today. It goes in with the lump sum."
                            : "Cash set aside for the mortgage today. It goes in as the lump sum."
                    }
                    unit="euro"
                    value={settings.reserve}
                    onChange={(reserve) => update({ reserve })}
                    slider={{
                        min: 0,
                        max: Math.max(50_000, defaults.reserve * 2),
                        step: 500,
                    }}
                />
                {fixLeft && (
                    <NumberField
                        label="Saved each month during the fix"
                        hint={`Put aside for the ${monthsLeft} left, then paid in with the lump sum.`}
                        unit="euro"
                        value={settings.monthlySaving}
                        onChange={(monthlySaving) => update({ monthlySaving })}
                        slider={{ min: 0, max: 3_000, step: 25 }}
                    />
                )}
                {fixLeft && !nil && (
                    <NumberField
                        label="Overpaid each month during the fix"
                        hint={`Paid in straight away, up to the fee-free allowance: ${describeAllowance(facts.allowance)}. Anything it turns away is kept for the lump sum.`}
                        unit="euro"
                        value={settings.monthlyOverpaymentDuringFix}
                        onChange={(monthlyOverpaymentDuringFix) =>
                            update({ monthlyOverpaymentDuringFix })
                        }
                        slider={{ min: 0, max: 3_000, step: 25 }}
                    />
                )}
                {fixLeft && nil && (
                    <p className="rounded-md bg-muted/60 p-3 text-sm">
                        The fix takes no overpayments, so savings wait for the
                        lump sum when it ends.
                    </p>
                )}
            </ControlGroup>

            <ControlGroup
                title={fixLeft ? "When the fix ends" : "The lump sum"}
            >
                <LumpSumField
                    plan={plan}
                    label={
                        fixLeft ? "Lump sum when the fix ends" : "Lump sum now"
                    }
                />
                <ChoiceField
                    label="Take the lump sum as"
                    hint="A shorter term saves more interest; a lower payment keeps the end date."
                    value={settings.lumpSumEffect}
                    options={[
                        { value: "reduceTerm", label: "A shorter term" },
                        { value: "reducePayment", label: "A lower payment" },
                    ]}
                    onChange={(lumpSumEffect) => update({ lumpSumEffect })}
                />
                {hasFix && (
                    <NumberField
                        label="Rate after the fix"
                        hint={`The rate expected at the refix. The scenario assumes ${percent(facts.followOnRate)}.`}
                        unit="percent"
                        value={settings.rateAfterFix}
                        min={0.01}
                        max={20}
                        onChange={(rateAfterFix) => update({ rateAfterFix })}
                        slider={{ min: 1, max: 8, step: 0.05 }}
                    />
                )}
            </ControlGroup>

            <ControlGroup title={hasFix ? "After the fix" : "Every month"}>
                <NumberField
                    label={
                        hasFix
                            ? "Overpaid each month after the fix"
                            : "Overpaid each month"
                    }
                    hint="Shortens the mortgage; the repayment stays the same."
                    unit="euro"
                    value={settings.monthlyOverpaymentAfterFix}
                    onChange={(monthlyOverpaymentAfterFix) =>
                        update({ monthlyOverpaymentAfterFix })
                    }
                    slider={{ min: 0, max: 3_000, step: 25 }}
                />
            </ControlGroup>
        </div>
    );
}

function Planner({
    scenario,
    facts,
}: {
    scenario: Scenario;
    facts: MortgageFacts;
}) {
    const plan = usePlan(scenario, facts);
    const { settings, result, isDefault, reset, today } = plan;
    const hasFix = facts.fixedMonths > 0;
    const fixLeft = result.savingMonths > 0;
    const steps = describePlanSteps(facts, settings, result);
    const target = describeLtvTarget(result);
    const chart = useMemo(
        () => balanceChartPoints(facts, result),
        [facts, result],
    );
    // The comparisons run several simulations each; let typing go first.
    const deferredSettings = useDeferredValue(settings);

    return (
        <div className="space-y-6">
            <PageHeader
                title="Pay it off"
                description="The plan, live. Change anything and every figure follows; the plan is kept in this browser and used on every page."
                actions={
                    !isDefault && (
                        <Button variant="outline" size="sm" onClick={reset}>
                            <RotateCcw aria-hidden />
                            Reset to the scenario's plan
                        </Button>
                    )
                }
            />

            <section
                aria-label="The plan in figures"
                aria-live="polite"
                className="grid grid-cols-2 gap-3 lg:grid-cols-4"
            >
                <Stat
                    label="Mortgage-free"
                    value={describeMonth(facts, result.payoffMonth)}
                    detail={
                        result.monthsSaved > 0
                            ? `${formatDuration(result.monthsSaved)} sooner`
                            : "No sooner than doing nothing"
                    }
                />
                <Stat
                    label="Interest saved"
                    value={euro(result.interestSaved)}
                    detail={`${euro(result.totalInterest)} interest in all`}
                />
                <Stat
                    label={fixLeft ? "Lump sum at the refix" : "Lump sum now"}
                    value={euro(result.lumpSumApplied)}
                    detail={
                        fixLeft
                            ? describeMonth(facts, result.refixMonth)
                            : undefined
                    }
                />
                <Stat
                    label={
                        hasFix
                            ? "Repayment after the refix"
                            : "Repayment after the lump sum"
                    }
                    value={
                        result.paymentAfterRefix > 0
                            ? euroPrecise(result.paymentAfterRefix)
                            : "Paid off"
                    }
                    detail={`at ${percent(result.rateAfterFix)}`}
                />
            </section>

            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,23rem)_minmax(0,1fr)]">
                <Section
                    title="Your plan"
                    description="Every change is saved as you type."
                    className="lg:sticky lg:top-20"
                >
                    <Controls facts={facts} plan={plan} />
                </Section>

                <div className="min-w-0 space-y-6">
                    <Section
                        title={fixLeft ? "When the fix ends" : "The lump sum"}
                        action={
                            hasFix && (
                                <a
                                    href={getPath("/refix")}
                                    className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                                >
                                    The refix
                                    <ArrowRight
                                        className="size-3.5"
                                        aria-hidden
                                    />
                                </a>
                            )
                        }
                    >
                        <div className="space-y-4">
                            <FactList
                                rows={[
                                    {
                                        label: "Cash by then",
                                        value: euro(result.cashAtRefix),
                                        detail:
                                            result.saved > 0
                                                ? `${euro(settings.reserve)} now and ${euro(result.saved)} saved`
                                                : undefined,
                                    },
                                    {
                                        label: "Paid in",
                                        value: euro(result.lumpSumApplied),
                                        detail:
                                            result.cashAfterLump > 0.5
                                                ? `${euro(result.cashAfterLump)} kept as cash`
                                                : undefined,
                                    },
                                    {
                                        label: "Balance",
                                        value: `${euro(result.balanceAtRefixBefore)} → ${euro(result.balanceAtRefixAfter)}`,
                                        detail: "before and after the lump sum",
                                    },
                                    {
                                        label: "Loan to value",
                                        value: `${percent(result.ltvAtRefixBefore, 1)} → ${percent(result.ltvAtRefixAfter, 1)}`,
                                        detail: `on a house worth ${euro(result.houseValueAtRefix)}`,
                                    },
                                    {
                                        label: "Repayment after",
                                        value:
                                            result.paymentAfterRefix > 0
                                                ? euroPrecise(
                                                      result.paymentAfterRefix,
                                                  )
                                                : "Paid off",
                                        detail: `${euroPrecise(result.baselinePaymentAfterRefix)} doing nothing`,
                                    },
                                ]}
                            />
                            {target && (
                                <Callout
                                    tone={target.reached ? "good" : "warning"}
                                >
                                    {target.text}
                                </Callout>
                            )}
                        </div>
                    </Section>

                    <Section
                        title="The plan, step by step"
                        description="Against doing nothing: the scheduled repayments at the same rates."
                    >
                        <div className="space-y-6">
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
                </div>
            </div>

            <Strategies
                facts={facts}
                settings={deferredSettings}
                today={today}
                apply={plan.update}
            />
            <Sensitivity
                facts={facts}
                settings={deferredSettings}
                today={today}
            />
        </div>
    );
}

/** The `/payoff` page: the household's plan, with every lever on it. */
export function Payoff() {
    return (
        <MortgagePage title="Pay it off">
            {(scenario, facts) => <Planner scenario={scenario} facts={facts} />}
        </MortgagePage>
    );
}
