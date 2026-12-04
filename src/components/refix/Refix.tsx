import { useDeferredValue, useMemo } from "react";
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
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { type PlanState, usePlan } from "@/hooks/use-plan";
import { formatDuration } from "@/lib/plan/dates";
import { describeLtvTarget } from "@/lib/plan/describe";
import { describeMonth, type MortgageFacts } from "@/lib/plan/facts";
import {
    ltvByHouseGrowth,
    ltvTargetProgress,
    refixTiming,
} from "@/lib/plan/refix";
import { euro, percent } from "@/lib/scenario/format";
import type { Scenario } from "@/lib/schemas/scenario";
import { LumpSumChoice } from "./LumpSumChoice";
import { RateTable } from "./RateTable";
import { TargetWorth } from "./TargetWorth";

function HouseValueField({
    facts,
    plan,
}: {
    facts: MortgageFacts;
    plan: PlanState;
}) {
    const { settings, result, update } = plan;
    const houseValue = settings.houseValue;
    return (
        <div className="space-y-3">
            <ChoiceField
                label="House value at the refix"
                hint={`Bought for ${euro(facts.propertyPrice)}.`}
                value={houseValue.mode}
                options={[
                    { value: "growth", label: "Growth from the price" },
                    { value: "value", label: "A valuation" },
                ]}
                onChange={(mode) =>
                    update({
                        houseValue:
                            mode === "value"
                                ? {
                                      mode,
                                      value: Math.round(
                                          result.houseValueAtRefix,
                                      ),
                                  }
                                : { mode, annualPercent: 0 },
                    })
                }
            />
            {houseValue.mode === "growth" ? (
                <NumberField
                    label="House prices each year"
                    hint={`Worth ${euro(result.houseValueAtRefix)} at the refix on this. 0% assumes no growth.`}
                    unit="percent"
                    value={houseValue.annualPercent}
                    min={-50}
                    max={50}
                    onChange={(annualPercent) =>
                        update({
                            houseValue: { mode: "growth", annualPercent },
                        })
                    }
                    slider={{ min: -5, max: 8, step: 0.5 }}
                />
            ) : (
                <NumberField
                    label="Valuation expected at the refix"
                    unit="euro"
                    value={houseValue.value}
                    min={1}
                    onChange={(value) =>
                        update({ houseValue: { mode: "value", value } })
                    }
                />
            )}
        </div>
    );
}

function TargetProgress({
    start,
    now,
    target,
}: {
    start: number;
    now: number;
    target: number;
}) {
    const progress = ltvTargetProgress(start, now, target);
    const text = `${percent(now, 1)} at the refix, from ${percent(start, 1)} at drawdown, toward ${target}%`;
    return (
        <div className="space-y-1.5">
            <div
                role="progressbar"
                aria-label="Progress toward the LTV target"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progress * 100)}
                aria-valuetext={text}
                className="h-3 overflow-hidden rounded-full bg-muted"
            >
                <div
                    className="h-full rounded-full bg-primary transition-[width]"
                    style={{ width: `${progress * 100}%` }}
                />
            </div>
            <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                <span>{percent(start, 1)} at drawdown</span>
                <span>{target}% target</span>
            </div>
        </div>
    );
}

function TargetSection({
    facts,
    plan,
}: {
    facts: MortgageFacts;
    plan: PlanState;
}) {
    const { settings, result, update } = plan;
    const target = result.ltvTarget;
    const sentence = describeLtvTarget(result);
    const growth = useMemo(
        () => ltvByHouseGrowth(facts, result, settings.targetLtvPercent),
        [facts, result, settings.targetLtvPercent],
    );
    const switchId = "ltv-target-on";

    return (
        <Section
            title="The LTV target"
            description="A loan to value to be under when the fix ends."
            className="lg:row-span-2"
        >
            <div className="space-y-5">
                <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
                    <div className="flex items-center gap-3 pb-2">
                        <Switch
                            id={switchId}
                            checked={settings.targetLtvPercent !== null}
                            onCheckedChange={(on) =>
                                update({
                                    targetLtvPercent: on
                                        ? (facts.switchingLtvPercent ?? 80)
                                        : null,
                                })
                            }
                        />
                        <Label htmlFor={switchId}>Aim for a target</Label>
                    </div>
                    {settings.targetLtvPercent !== null && (
                        <NumberField
                            label="Target loan to value"
                            unit="percent"
                            value={settings.targetLtvPercent}
                            min={1}
                            max={100}
                            onChange={(targetLtvPercent) =>
                                update({ targetLtvPercent })
                            }
                        />
                    )}
                </div>

                {target && sentence && (
                    <>
                        <Callout tone={sentence.reached ? "good" : "warning"}>
                            {sentence.text}
                        </Callout>
                        <TargetProgress
                            start={facts.ltvAtDrawdownPercent}
                            now={result.ltvAtRefixAfter}
                            target={target.targetLtvPercent}
                        />
                        <FactList
                            rows={[
                                {
                                    label: "Balance that meets it",
                                    value: euro(target.targetBalance),
                                    detail: `${target.targetLtvPercent}% of ${euro(result.houseValueAtRefix)}`,
                                },
                                {
                                    label: "Lump sum it takes",
                                    value: euro(target.requiredLumpSum),
                                    detail: `the plan pays in ${euro(result.lumpSumApplied)}`,
                                },
                                ...(target.status === "short"
                                    ? [
                                          {
                                              label: "Shortfall",
                                              value: euro(target.shortfall),
                                          },
                                          {
                                              label: "To close it",
                                              value:
                                                  target.extraMonthlySaving !==
                                                  undefined
                                                      ? `${euro(target.extraMonthlySaving)} a month more`
                                                      : "No time left to save",
                                              detail:
                                                  target.extraMonthlySaving !==
                                                  undefined
                                                      ? `saved for the ${formatDuration(target.monthsToSave)} left${settings.lumpSum !== null ? ", with the set lump sum raised to match" : ""}`
                                                      : undefined,
                                          },
                                      ]
                                    : []),
                            ]}
                        />
                        <div className="space-y-2">
                            <h3 className="text-sm font-medium">
                                If house prices grow
                            </h3>
                            <div className="relative overflow-x-auto rounded-md border">
                                <table className="w-full min-w-[24rem] text-sm">
                                    <caption className="sr-only">
                                        Loan to value at the refix by house
                                        price growth
                                    </caption>
                                    <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                                        <tr>
                                            <th
                                                scope="col"
                                                className="px-3 py-2 font-medium"
                                            >
                                                Growth
                                            </th>
                                            <th
                                                scope="col"
                                                className="px-3 py-2 text-right font-medium"
                                            >
                                                House value
                                            </th>
                                            <th
                                                scope="col"
                                                className="px-3 py-2 text-right font-medium"
                                            >
                                                LTV after
                                            </th>
                                            <th
                                                scope="col"
                                                className="px-3 py-2 text-right font-medium"
                                            >
                                                Lump sum needed
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="tabular-nums">
                                        {growth.map((row) => (
                                            <tr
                                                key={row.annualPercent}
                                                className="border-t"
                                            >
                                                <th
                                                    scope="row"
                                                    className="px-3 py-2 text-left font-normal"
                                                >
                                                    {percent(
                                                        row.annualPercent,
                                                        0,
                                                    )}
                                                </th>
                                                <td className="px-3 py-2 text-right">
                                                    {euro(row.houseValue)}
                                                </td>
                                                <td className="px-3 py-2 text-right">
                                                    {percent(row.ltvAfter, 1)}
                                                    <span className="ml-1.5 text-xs text-muted-foreground">
                                                        {row.target?.status ===
                                                        "short"
                                                            ? "short"
                                                            : "reached"}
                                                    </span>
                                                </td>
                                                <td className="px-3 py-2 text-right">
                                                    {euro(
                                                        row.target
                                                            ?.requiredLumpSum,
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                            <p className="text-xs text-muted-foreground">
                                Growth from the purchase price to the refix,
                                with the plan's balance and lump sum as they
                                are. A valuation is what the lender goes by.
                            </p>
                        </div>
                    </>
                )}
            </div>
        </Section>
    );
}

function RefixPlanner({
    scenario,
    facts,
}: {
    scenario: Scenario;
    facts: MortgageFacts;
}) {
    const plan = usePlan(scenario, facts);
    const { settings, result, today } = plan;
    const timing = refixTiming(facts, today);
    const deferredSettings = useDeferredValue(settings);
    const hasFix = timing.status !== "no-fix";
    const when = hasFix ? "at the refix" : "now";

    return (
        <div className="space-y-6">
            <PageHeader
                title="The refix"
                description="Everything about the day the fix ends: the balance, the loan to value, the rate, and what to do with the lump sum."
            />

            {!hasFix && (
                <Callout tone="info">
                    This loan has no fixed rate, so there is no refix. The
                    figures below are for a lump sum paid in now.
                </Callout>
            )}

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {timing.status !== "no-fix" && (
                    <>
                        <Stat
                            label="The fix ends"
                            value={describeMonth(facts, timing.month)}
                            detail={`after ${formatDuration(facts.fixedMonths)}`}
                        />
                        <Stat
                            label="Time to go"
                            value={
                                timing.status === "ahead"
                                    ? formatDuration(timing.monthsToGo)
                                    : timing.status === "ended"
                                      ? "Ended"
                                      : "—"
                            }
                            detail={
                                timing.status === "undated"
                                    ? "Add the drawdown date to count down"
                                    : timing.status === "ended"
                                      ? "The lump sum is taken as now"
                                      : "to save for the lump sum"
                            }
                        />
                    </>
                )}
                <Stat
                    label={`Balance ${when}`}
                    value={euro(result.balanceAtRefixBefore)}
                    detail={`${euro(result.balanceAtRefixAfter)} after the lump sum`}
                />
                <Stat
                    label={`Loan to value ${when}`}
                    value={percent(result.ltvAtRefixAfter, 1)}
                    detail={`${percent(result.ltvAtRefixBefore, 1)} before the lump sum`}
                />
            </div>

            <div className="grid items-start gap-6 lg:grid-cols-2">
                <Section
                    title={`Loan to value ${when}`}
                    description="The balance against what the house is worth then."
                >
                    <div className="space-y-6">
                        <HouseValueField facts={facts} plan={plan} />
                        <LumpSumField
                            plan={plan}
                            label={
                                hasFix
                                    ? "Lump sum at the refix"
                                    : "Lump sum now"
                            }
                        />
                        <FactList
                            rows={[
                                {
                                    label: "Balance",
                                    value: euro(result.balanceAtRefixBefore),
                                    detail: "on the plan, before the lump sum",
                                },
                                {
                                    label: "House value",
                                    value: euro(result.houseValueAtRefix),
                                },
                                {
                                    label: "Before the lump sum",
                                    value: percent(result.ltvAtRefixBefore, 1),
                                },
                                {
                                    label: "Lump sum",
                                    value: euro(result.lumpSumApplied),
                                },
                                {
                                    label: "After the lump sum",
                                    value: percent(result.ltvAtRefixAfter, 1),
                                },
                            ]}
                        />
                    </div>
                </Section>

                <TargetSection facts={facts} plan={plan} />
                <TargetWorth
                    facts={facts}
                    plan={plan}
                    settings={deferredSettings}
                />
            </div>

            {hasFix && (
                <RateTable
                    facts={facts}
                    scenario={scenario}
                    plan={plan}
                    settings={deferredSettings}
                />
            )}
            <LumpSumChoice
                facts={facts}
                plan={plan}
                settings={deferredSettings}
            />
        </div>
    );
}

/** The `/refix` page: the day the fix ends. */
export function Refix() {
    return (
        <MortgagePage title="The refix">
            {(scenario, facts) => (
                <RefixPlanner scenario={scenario} facts={facts} />
            )}
        </MortgagePage>
    );
}
