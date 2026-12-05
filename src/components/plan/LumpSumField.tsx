import type { PlanState } from "@/hooks/use-plan";
import { euro } from "@/lib/scenario/format";
import { ChoiceField, NumberField } from "./fields";

/** The lump sum: everything available when the fix ends, or a set amount. */
export function LumpSumField({
    plan,
    label,
}: {
    plan: Pick<PlanState, "settings" | "result" | "update">;
    label: string;
}) {
    const { settings, result, update } = plan;
    const available = result.cashAtRefix;
    const sources = [
        settings.reserve > 0 && `${euro(settings.reserve)} reserve`,
        result.saved > 0 && `${euro(result.saved)} saved`,
        result.overpaymentRequestedDuringFix -
            result.overpaymentAppliedDuringFix >
            0.5 &&
            `${euro(result.overpaymentRequestedDuringFix - result.overpaymentAppliedDuringFix)} the allowance turned away`,
    ].filter(Boolean);

    return (
        <div className="space-y-3">
            <ChoiceField
                label={label}
                hint={`${euro(available)} available${sources.length > 0 ? `: ${sources.join(", ")}` : ""}.`}
                value={settings.lumpSum === null ? "all" : "set"}
                options={[
                    { value: "all", label: "Everything available" },
                    { value: "set", label: "A set amount" },
                ]}
                onChange={(choice) =>
                    update({
                        lumpSum:
                            choice === "all" ? null : Math.round(available),
                    })
                }
            />
            {settings.lumpSum !== null && (
                <NumberField
                    label="Lump sum to pay in"
                    unit="euro"
                    value={settings.lumpSum}
                    onChange={(lumpSum) => update({ lumpSum })}
                    slider={{
                        min: 0,
                        max: Math.max(
                            1_000,
                            Math.ceil(available / 1_000) * 1_000,
                        ),
                        step: 500,
                    }}
                />
            )}
            {result.lumpSumApplied < result.lumpSum - 0.5 ? (
                <p className="text-sm text-muted-foreground">
                    {euro(result.lumpSumApplied)} clears the loan, so that is
                    all that goes in.
                </p>
            ) : result.cashAfterLump > 0.5 ? (
                <p className="text-sm text-muted-foreground">
                    Holds back {euro(result.cashAfterLump)} as cash.
                </p>
            ) : result.cashAfterLump < -0.5 ? (
                <p className="text-sm text-destructive">
                    That is {euro(-result.cashAfterLump)} more than the plan
                    provides by then.
                </p>
            ) : null}
        </div>
    );
}
