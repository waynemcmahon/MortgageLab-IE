import { useMemo } from "react";
import { Badge, Section } from "@/components/plan/parts";
import { Button } from "@/components/ui/button";
import type { PlanState } from "@/hooks/use-plan";
import { describeMonth, type MortgageFacts } from "@/lib/plan/facts";
import { compareRefixRates } from "@/lib/plan/refix";
import { euro, euroPrecise, percent } from "@/lib/scenario/format";
import type { PlanSettings } from "@/lib/schemas/plan";
import type { Scenario } from "@/lib/schemas/scenario";

const signed = (amount: number, format: (n: number) => string) =>
    Math.abs(amount) < 0.5
        ? "—"
        : `${amount > 0 ? "+" : "−"}${format(Math.abs(amount))}`;

/** The plan at each candidate rate for the refix. */
export function RateTable({
    facts,
    scenario,
    plan,
    settings,
}: {
    facts: MortgageFacts;
    scenario: Scenario;
    plan: PlanState;
    settings: PlanSettings;
}) {
    const rows = useMemo(
        () =>
            compareRefixRates(facts, settings, plan.today, [
                facts.followOnRate,
                ...scenario.assumptions.refixRates,
            ]),
        [facts, settings, plan.today, scenario.assumptions.refixRates],
    );
    const higherEndsSooner = rows.some(
        (row, i) => i > 0 && row.payoffMonth < rows[i - 1].payoffMonth,
    );
    const targetRateInForce =
        plan.result.rateAfterFix !== plan.settings.rateAfterFix;

    return (
        <Section
            title="Rate at the refix"
            description={`The plan as it stands at each rate the scenario lists, compared with the ${percent(settings.rateAfterFix)} assumed.`}
        >
            <div className="space-y-3">
                <div className="relative overflow-x-auto rounded-md border">
                    <table className="w-full min-w-[40rem] text-sm">
                        <caption className="sr-only">
                            Repayment and interest at each refix rate
                        </caption>
                        <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                            <tr>
                                <th
                                    scope="col"
                                    className="px-3 py-2 font-medium"
                                >
                                    Rate
                                </th>
                                <th
                                    scope="col"
                                    className="px-3 py-2 text-right font-medium"
                                >
                                    Repayment after
                                </th>
                                <th
                                    scope="col"
                                    className="px-3 py-2 text-right font-medium"
                                >
                                    Interest in all
                                </th>
                                <th
                                    scope="col"
                                    className="px-3 py-2 text-right font-medium"
                                >
                                    Mortgage-free
                                </th>
                                <th scope="col" className="px-3 py-2">
                                    <span className="sr-only">Action</span>
                                </th>
                            </tr>
                        </thead>
                        <tbody className="tabular-nums">
                            {rows.map((row) => (
                                <tr key={row.rate} className="border-t">
                                    <th
                                        scope="row"
                                        className="px-3 py-2 text-left font-medium"
                                    >
                                        {percent(row.rate)}
                                    </th>
                                    <td className="px-3 py-2 text-right">
                                        {euroPrecise(row.paymentAfterRefix)}
                                        <span className="block text-xs text-muted-foreground">
                                            {signed(
                                                row.paymentDifference,
                                                euroPrecise,
                                            )}
                                        </span>
                                    </td>
                                    <td className="px-3 py-2 text-right">
                                        {euro(row.totalInterest)}
                                        <span className="block text-xs text-muted-foreground">
                                            {signed(
                                                row.interestDifference,
                                                euro,
                                            )}
                                        </span>
                                    </td>
                                    <td className="px-3 py-2 text-right">
                                        {describeMonth(facts, row.payoffMonth)}
                                    </td>
                                    <td className="px-3 py-2 text-right">
                                        {row.isAssumed ? (
                                            <Badge tone="primary">
                                                Assumed
                                            </Badge>
                                        ) : (
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                aria-label={`Assume ${percent(row.rate)} after the fix`}
                                                onClick={() =>
                                                    plan.update({
                                                        rateAfterFix: row.rate,
                                                    })
                                                }
                                            >
                                                Assume this
                                            </Button>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                {higherEndsSooner && (
                    <p className="text-xs text-muted-foreground">
                        A higher rate raises the repayment while the
                        overpayments stay the same, so at a higher rate the
                        mortgage can end a little sooner yet cost more in
                        interest.
                    </p>
                )}
                {targetRateInForce && (
                    <p className="text-xs text-muted-foreground">
                        Each row shows the plan at that rate. The plan itself
                        assumes {percent(plan.result.rateAfterFix)}, the rate
                        entered for reaching the LTV target.
                    </p>
                )}
            </div>
        </Section>
    );
}
