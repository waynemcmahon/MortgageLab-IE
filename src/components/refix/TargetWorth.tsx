import { useMemo } from "react";
import { NumberField } from "@/components/plan/fields";
import { Callout, FactList, Section } from "@/components/plan/parts";
import type { PlanState } from "@/hooks/use-plan";
import type { MortgageFacts } from "@/lib/plan/facts";
import { ltvTargetWorth } from "@/lib/plan/refix";
import { euro, euroPrecise, percent } from "@/lib/scenario/format";
import type { PlanSettings } from "@/lib/schemas/plan";

const saving = (amount: number, unit: string) =>
    amount >= 0
        ? `${euro(amount)}${unit} less`
        : `${euro(-amount)}${unit} more`;

/**
 * What reaching the LTV target is worth, on the household's own figure for
 * the rate it would bring. With no figure entered it claims nothing.
 */
export function TargetWorth({
    facts,
    plan,
    settings,
}: {
    facts: MortgageFacts;
    plan: PlanState;
    /** Deferred while typing; the input itself reads the live settings. */
    settings: PlanSettings;
}) {
    const worth = useMemo(
        () => ltvTargetWorth(facts, settings, plan.today),
        [facts, settings, plan.today],
    );
    const live = plan.settings;

    return (
        <Section
            title="What reaching the target is worth"
            description="Only what you enter here: nothing is assumed about the rate."
        >
            <div className="space-y-4">
                <NumberField
                    label="Rate if we reach the target"
                    hint="Leave empty if reaching it would not change the rate."
                    unit="percent"
                    value={live.rateAtTarget}
                    min={0.01}
                    max={20}
                    placeholder="None"
                    onChange={(rateAtTarget) => plan.update({ rateAtTarget })}
                    onClear={() => plan.update({ rateAtTarget: null })}
                />

                {worth.status === "no-target" && (
                    <p className="text-sm text-muted-foreground">
                        Turn on an LTV target to see what reaching it is worth.
                    </p>
                )}
                {worth.status === "no-rate" && (
                    <Callout tone="info">
                        Reaching the target changes the loan to value but, on
                        the figures entered, not the rate, so the plan counts no
                        saving from it.
                    </Callout>
                )}
                {worth.status === "worth" && (
                    <>
                        <FactList
                            rows={[
                                {
                                    label: "Rate after the fix",
                                    value: `${percent(worth.rateIfReached)} instead of ${percent(worth.rateOtherwise)}`,
                                },
                                {
                                    label: "Repayment",
                                    value: euroPrecise(worth.paymentIfReached),
                                    detail: saving(
                                        worth.paymentSaving,
                                        " a month",
                                    ),
                                },
                                {
                                    label: "Interest over the loan",
                                    value: euro(worth.interestIfReached),
                                    detail: saving(worth.interestSaving, ""),
                                },
                            ]}
                        />
                        <p className="text-xs text-muted-foreground">
                            Depends entirely on the{" "}
                            {percent(worth.rateIfReached)} entered above.{" "}
                            {worth.planReaches
                                ? `Both figures use the plan's ${euro(worth.lumpSum)} lump sum.`
                                : `The plan does not reach the target yet; both figures use the ${euro(worth.lumpSum)} lump sum it would take.`}
                        </p>
                    </>
                )}
            </div>
        </Section>
    );
}
