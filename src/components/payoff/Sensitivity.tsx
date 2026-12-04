import { useMemo, useState } from "react";
import { ChoiceField } from "@/components/plan/fields";
import { Section } from "@/components/plan/parts";
import { formatDuration } from "@/lib/plan/dates";
import { describeMonth, type MortgageFacts } from "@/lib/plan/facts";
import { planSensitivity } from "@/lib/plan/sensitivity";
import { euro } from "@/lib/scenario/format";
import type { PlanSettings } from "@/lib/schemas/plan";

const STEPS = ["50", "100", "250", "500"] as const;

/** What a little more each month does, lever by lever. */
export function Sensitivity({
    facts,
    settings,
    today,
}: {
    facts: MortgageFacts;
    settings: PlanSettings;
    today: Date;
}) {
    const [step, setStep] = useState<(typeof STEPS)[number]>("100");
    const { levers } = useMemo(
        () => planSensitivity(facts, settings, today, Number(step)),
        [facts, settings, today, step],
    );
    if (levers.length === 0) return null;

    return (
        <Section
            title="What each extra euro does"
            description="The plan as it stands, with one thing changed. Compare the interest saved per euro to see where extra effort pays most."
        >
            <div className="space-y-4">
                <ChoiceField
                    label="Extra each month"
                    value={step}
                    options={STEPS.map((value) => ({
                        value,
                        label: euro(Number(value)),
                    }))}
                    onChange={setStep}
                />
                <div className="relative overflow-x-auto rounded-md border">
                    <table className="w-full min-w-[36rem] text-sm">
                        <caption className="sr-only">
                            The effect of {euro(Number(step))} more a month
                        </caption>
                        <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                            <tr>
                                <th
                                    scope="col"
                                    className="px-3 py-2 font-medium"
                                >
                                    {euro(Number(step))} more a month
                                </th>
                                <th
                                    scope="col"
                                    className="px-3 py-2 text-right font-medium"
                                >
                                    Extra put in
                                </th>
                                <th
                                    scope="col"
                                    className="px-3 py-2 text-right font-medium"
                                >
                                    Mortgage-free
                                </th>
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
                                    Per €1 put in
                                </th>
                            </tr>
                        </thead>
                        <tbody className="tabular-nums">
                            {levers.map((lever) => (
                                <tr key={lever.id} className="border-t">
                                    <th
                                        scope="row"
                                        className="px-3 py-2 text-left font-medium"
                                    >
                                        {lever.label}
                                        {lever.reachesTarget && (
                                            <span className="block text-xs font-normal text-muted-foreground">
                                                Carries the plan to the LTV
                                                target
                                                {settings.rateAtTarget !==
                                                    null &&
                                                    " and the rate entered for it"}
                                            </span>
                                        )}
                                    </th>
                                    <td className="px-3 py-2 text-right">
                                        {euro(lever.extraPaidIn)}
                                    </td>
                                    <td className="px-3 py-2 text-right">
                                        {describeMonth(
                                            facts,
                                            lever.payoffMonth,
                                        )}
                                        <span className="block text-xs text-muted-foreground">
                                            {lever.monthsSaved > 0
                                                ? `${formatDuration(lever.monthsSaved)} sooner`
                                                : "no sooner"}
                                        </span>
                                    </td>
                                    <td className="px-3 py-2 text-right">
                                        {euro(lever.interestSaved)}
                                    </td>
                                    <td className="px-3 py-2 text-right font-medium">
                                        {`€${lever.interestSavedPerEuro.toFixed(2)}`}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <p className="text-xs text-muted-foreground">
                    {levers.some((lever) => lever.id === "save-during-fix") &&
                        "Money saved during the fix waits as cash until the lump sum, so it cancels interest only from the refix on. "}
                    Overpaying after the fix runs until the mortgage is paid
                    off, so it asks for more money in all.
                </p>
            </div>
        </Section>
    );
}
