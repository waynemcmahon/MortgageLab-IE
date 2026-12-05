import { Check, Trophy } from "lucide-react";
import { useMemo, useState } from "react";
import { NumberField } from "@/components/plan/fields";
import { Badge, Section } from "@/components/plan/parts";
import { Button } from "@/components/ui/button";
import { formatDuration } from "@/lib/plan/dates";
import { describeMonth, type MortgageFacts } from "@/lib/plan/facts";
import { samePlanSettings } from "@/lib/plan/settings";
import {
    budgetFromSettings,
    compareStrategies,
    type StrategyBudget,
} from "@/lib/plan/strategies";
import { euro, percent } from "@/lib/scenario/format";
import type { PlanSettings } from "@/lib/schemas/plan";

/**
 * The named strategies side by side on one budget. The budget follows the
 * plan until the reader changes it or picks a strategy; then it holds still,
 * so choosing a plan that spends less does not shrink the comparison.
 */
export function Strategies({
    facts,
    settings,
    today,
    apply,
}: {
    facts: MortgageFacts;
    settings: PlanSettings;
    today: Date;
    apply: (settings: PlanSettings) => void;
}) {
    const planBudget = useMemo(() => budgetFromSettings(settings), [settings]);
    const [held, setHeld] = useState<StrategyBudget | null>(null);
    const budget = held ?? planBudget;
    const { strategies, bestId } = useMemo(
        () => compareStrategies(facts, settings, budget, today),
        [facts, settings, budget, today],
    );
    const hasFix = facts.fixedMonths > 0;
    const fixLeft = strategies[0].result.savingMonths > 0;
    const setBudget = (changes: Partial<StrategyBudget>) =>
        setHeld({ ...budget, ...changes });

    return (
        <Section
            title="Ways to pay it off"
            description={`Each runs on the same money and the same rates (${percent(settings.rateAfterFix)} after the fix${
                settings.rateAtTarget !== null &&
                settings.targetLtvPercent !== null
                    ? `, or the ${percent(settings.rateAtTarget)} entered for a plan that reaches ${settings.targetLtvPercent}% LTV`
                    : ""
            }), so only how the money is used differs. Best is the least interest.`}
        >
            <div className="space-y-5">
                <details className="rounded-md border bg-muted/30 p-3 text-sm">
                    <summary className="cursor-pointer">
                        Budget: {euro(budget.reserve)} now
                        {fixLeft &&
                            `, ${euro(budget.monthlyDuringFix)} a month during the fix`}
                        , {euro(budget.monthlyAfterFix)} a month
                        {hasFix ? " after it" : ""}
                        {held ? " (set here)" : " (from your plan)"}
                    </summary>
                    <div className="mt-4 grid gap-4 sm:grid-cols-3">
                        <NumberField
                            label="Cash now"
                            unit="euro"
                            value={budget.reserve}
                            onChange={(reserve) => setBudget({ reserve })}
                        />
                        {fixLeft && (
                            <NumberField
                                label="Each month during the fix"
                                unit="euro"
                                value={budget.monthlyDuringFix}
                                onChange={(monthlyDuringFix) =>
                                    setBudget({ monthlyDuringFix })
                                }
                            />
                        )}
                        <NumberField
                            label={
                                hasFix
                                    ? "Each month after the fix"
                                    : "Each month"
                            }
                            unit="euro"
                            value={budget.monthlyAfterFix}
                            onChange={(monthlyAfterFix) =>
                                setBudget({ monthlyAfterFix })
                            }
                        />
                    </div>
                    {held && (
                        <Button
                            variant="link"
                            size="sm"
                            className="mt-2 px-0"
                            onClick={() => setHeld(null)}
                        >
                            Use the plan's budget again
                        </Button>
                    )}
                </details>

                <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {strategies.map((strategy) => {
                        const { result } = strategy;
                        const isBest = strategy.id === bestId;
                        const isCurrent = samePlanSettings(
                            strategy.settings,
                            settings,
                        );
                        return (
                            <li
                                key={strategy.id}
                                aria-label={strategy.label}
                                className="flex flex-col gap-3 rounded-xl border p-4 data-[best=true]:border-primary/60 data-[best=true]:bg-primary/5"
                                data-best={isBest}
                            >
                                <div className="space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <h3 className="font-medium">
                                            {strategy.label}
                                        </h3>
                                        {isBest && (
                                            <Badge tone="primary">
                                                <Trophy
                                                    className="size-3"
                                                    aria-hidden
                                                />
                                                Best
                                            </Badge>
                                        )}
                                        {isCurrent && (
                                            <Badge>
                                                <Check
                                                    className="size-3"
                                                    aria-hidden
                                                />
                                                Your plan
                                            </Badge>
                                        )}
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        {strategy.description}
                                    </p>
                                </div>
                                <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm tabular-nums">
                                    <div>
                                        <dt className="text-xs text-muted-foreground">
                                            Mortgage-free
                                        </dt>
                                        <dd className="font-medium">
                                            {describeMonth(
                                                facts,
                                                result.payoffMonth,
                                            )}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt className="text-xs text-muted-foreground">
                                            Interest
                                        </dt>
                                        <dd className="font-medium">
                                            {euro(result.totalInterest)}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt className="text-xs text-muted-foreground">
                                            {hasFix
                                                ? "Lump sum at the refix"
                                                : "Lump sum"}
                                        </dt>
                                        <dd className="font-medium">
                                            {euro(result.lumpSumApplied)}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt className="text-xs text-muted-foreground">
                                            Cash kept
                                        </dt>
                                        <dd className="font-medium">
                                            {euro(
                                                strategy.id === "nothing"
                                                    ? budget.reserve
                                                    : Math.max(
                                                          0,
                                                          result.cashAfterLump,
                                                      ),
                                            )}
                                        </dd>
                                    </div>
                                </dl>
                                <p className="text-xs text-muted-foreground">
                                    {strategy.id === "nothing"
                                        ? "The reference point."
                                        : result.interestSaved > 0.5
                                          ? `Saves ${euro(result.interestSaved)} and ${formatDuration(result.monthsSaved)} against doing nothing.`
                                          : "Saves nothing against doing nothing."}
                                </p>
                                {strategy.id !== "nothing" && (
                                    <Button
                                        variant={
                                            isCurrent ? "outline" : "secondary"
                                        }
                                        size="sm"
                                        className="mt-auto self-start"
                                        disabled={isCurrent}
                                        onClick={() => {
                                            setHeld(budget);
                                            apply(strategy.settings);
                                        }}
                                    >
                                        {isCurrent ? "In use" : "Use this plan"}
                                    </Button>
                                )}
                            </li>
                        );
                    })}
                </ul>
            </div>
        </Section>
    );
}
