import { RotateCcw } from "lucide-react";
import { useMemo, useState } from "react";
import { NumberField } from "@/components/plan/fields";
import { HouseCostTable } from "@/components/plan/HouseCostTable";
import { MortgagePage } from "@/components/plan/MortgagePage";
import { Callout, PageHeader, Section } from "@/components/plan/parts";
import { Button } from "@/components/ui/button";
import { usePlan } from "@/hooks/use-plan";
import {
    assessIncomeScenarios,
    type IncomeScenarioOutcome,
    type MemberShare,
} from "@/lib/mortgage/household-split";
import { type MortgageFacts, monthlyHouseCost } from "@/lib/plan/facts";
import { euro, percent } from "@/lib/scenario/format";
import type {
    Household as HouseholdData,
    Scenario,
} from "@/lib/schemas/scenario";

function LeftOver({ share }: { share: MemberShare }) {
    return share.leftOver < 0 ? (
        <span className="font-medium text-destructive">
            short by {euro(-share.leftOver)}
        </span>
    ) : (
        euro(share.leftOver)
    );
}

/** Each member under one set of incomes: as agreed, and strictly by income. */
function SplitTable({
    outcome,
    caption,
}: {
    outcome: IncomeScenarioOutcome;
    caption: string;
}) {
    const hasFixed = outcome.asAgreed.members.some(
        (share, i) =>
            Math.abs(
                share.contribution -
                    outcome.proportional.members[i].contribution,
            ) > 0.5,
    );
    return (
        <div className="relative overflow-x-auto rounded-md border">
            <table className="w-full min-w-[34rem] text-sm tabular-nums">
                <caption className="sr-only">{caption}</caption>
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                    <tr>
                        <th
                            scope="col"
                            className="px-3 py-2 text-left font-medium"
                        >
                            Who
                        </th>
                        <th
                            scope="col"
                            className="px-3 py-2 text-right font-medium"
                        >
                            Net income
                        </th>
                        <th
                            scope="col"
                            className="px-3 py-2 text-right font-medium"
                        >
                            Pays, as agreed
                        </th>
                        <th
                            scope="col"
                            className="px-3 py-2 text-right font-medium"
                        >
                            Left over
                        </th>
                        {hasFixed && (
                            <>
                                <th
                                    scope="col"
                                    className="px-3 py-2 text-right font-medium"
                                >
                                    Pays, by income
                                </th>
                                <th
                                    scope="col"
                                    className="px-3 py-2 text-right font-medium"
                                >
                                    Left over
                                </th>
                            </>
                        )}
                    </tr>
                </thead>
                <tbody>
                    {outcome.asAgreed.members.map((share, i) => {
                        const proportional = outcome.proportional.members[i];
                        return (
                            <tr key={share.id} className="border-t">
                                <th
                                    scope="row"
                                    className="px-3 py-2 text-left font-medium"
                                >
                                    {share.label}
                                </th>
                                <td className="px-3 py-2 text-right">
                                    {euro(share.netMonthlyIncome)}
                                    <span className="block text-xs text-muted-foreground">
                                        {percent(share.incomeSharePercent, 0)}{" "}
                                        of the household
                                    </span>
                                </td>
                                <td className="px-3 py-2 text-right">
                                    {euro(share.contribution)}
                                    {Number.isFinite(
                                        share.costToIncomePercent,
                                    ) && (
                                        <span className="block text-xs text-muted-foreground">
                                            {percent(
                                                share.costToIncomePercent,
                                                0,
                                            )}{" "}
                                            of income
                                        </span>
                                    )}
                                </td>
                                <td className="px-3 py-2 text-right">
                                    <LeftOver share={share} />
                                </td>
                                {hasFixed && (
                                    <>
                                        <td className="px-3 py-2 text-right">
                                            {euro(proportional.contribution)}
                                        </td>
                                        <td className="px-3 py-2 text-right">
                                            <LeftOver share={proportional} />
                                        </td>
                                    </>
                                )}
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}

function TryIncomes({
    household,
    totalCost,
}: {
    household: HouseholdData;
    totalCost: number;
}) {
    const actual = useMemo(
        () =>
            Object.fromEntries(
                household.members.map((m) => [m.id, m.netMonthlyIncome]),
            ),
        [household.members],
    );
    const [incomes, setIncomes] = useState<Record<string, number>>(actual);
    const [outcome] = assessIncomeScenarios(totalCost, household.members, [
        { label: "Tried", incomes },
    ]);
    const changed = household.members.some(
        (m) => incomes[m.id] !== m.netMonthlyIncome,
    );

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-6">
                {household.members.map((member) => (
                    <NumberField
                        key={member.id}
                        label={`${member.label}, net a month`}
                        unit="euro"
                        value={incomes[member.id]}
                        onChange={(income) =>
                            setIncomes({ ...incomes, [member.id]: income })
                        }
                    />
                ))}
                {changed && (
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setIncomes(actual)}
                    >
                        <RotateCcw aria-hidden />
                        Back to the actual incomes
                    </Button>
                )}
            </div>
            <SplitTable
                outcome={outcome}
                caption="The split with the incomes tried"
            />
            <p className="text-xs text-muted-foreground">
                Only for trying things out: nothing here is saved.
            </p>
        </div>
    );
}

function HouseholdPlanner({
    scenario,
    facts,
}: {
    scenario: Scenario;
    facts: MortgageFacts;
}) {
    const { result } = usePlan(scenario, facts);
    const cost = monthlyHouseCost(
        facts.scheduledPayment,
        scenario.runningCosts,
    );
    const { household } = scenario;
    const hasFix = facts.fixedMonths > 0;
    const [today] = household
        ? assessIncomeScenarios(cost.total, household.members, [
              { label: "Today", incomes: {} },
          ])
        : [];
    const scenarios = household
        ? assessIncomeScenarios(
              cost.total,
              household.members,
              household.scenarios,
          )
        : [];

    return (
        <div className="space-y-6">
            <PageHeader
                title="Household"
                description="What the house costs each month, who pays what, and what happens if an income changes."
            />

            <div className="space-y-6">
                <Section
                    title="Monthly cost of the house"
                    description={
                        cost.hasEstimates
                            ? "Items marked estimate are not yet from a bill or policy."
                            : undefined
                    }
                >
                    <div className="max-w-md">
                        <HouseCostTable cost={cost} />
                    </div>
                    {hasFix && result.paymentAfterRefix > 0 && (
                        <p className="mt-3 text-xs text-muted-foreground">
                            After the fix the repayment is{" "}
                            {euro(result.paymentAfterRefix)} on the plan, at{" "}
                            {percent(result.rateAfterFix)}.
                        </p>
                    )}
                </Section>

                <Section
                    title="Who pays what"
                    description={
                        household
                            ? `${euro(cost.total)} a month, as agreed and as it would be strictly in proportion to income.`
                            : undefined
                    }
                >
                    {today ? (
                        <SplitTable
                            outcome={today}
                            caption="Who pays what today"
                        />
                    ) : (
                        <p className="text-sm text-muted-foreground">
                            Add a <code>household</code> section to the
                            scenario, with each person's net income and any
                            agreed contribution, to see the split.
                        </p>
                    )}
                </Section>
            </div>

            {household && (
                <Section
                    title="If an income changes"
                    description="A fixed contribution is what breaks when the income behind it goes, so each case is shown as agreed and re-proportioned."
                >
                    <div className="space-y-6">
                        {scenarios.map((outcome) => (
                            <div key={outcome.label} className="space-y-2">
                                <h3 className="text-sm font-medium">
                                    {outcome.label}
                                </h3>
                                {!outcome.asAgreed.affordable && (
                                    <Callout tone="warning">
                                        As agreed, someone cannot cover their
                                        share from income.
                                    </Callout>
                                )}
                                <SplitTable
                                    outcome={outcome}
                                    caption={outcome.label}
                                />
                            </div>
                        ))}
                        <div className="space-y-3 border-t pt-5">
                            <h3 className="text-sm font-medium">
                                Try a change
                            </h3>
                            <TryIncomes
                                household={household}
                                totalCost={cost.total}
                            />
                        </div>
                    </div>
                </Section>
            )}
        </div>
    );
}

/** The `/household` page: the monthly cost and who carries it. */
export function Household() {
    return (
        <MortgagePage title="Household">
            {(scenario, facts) => (
                <HouseholdPlanner scenario={scenario} facts={facts} />
            )}
        </MortgagePage>
    );
}
