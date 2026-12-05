import { useMemo } from "react";
import { Badge, Section } from "@/components/plan/parts";
import { Button } from "@/components/ui/button";
import type { PlanState } from "@/hooks/use-plan";
import { describeMonth, type MortgageFacts } from "@/lib/plan/facts";
import { compareLumpSumEffects } from "@/lib/plan/refix";
import { euro, euroPrecise } from "@/lib/scenario/format";
import type { PlanSettings } from "@/lib/schemas/plan";

const OPTIONS = [
    {
        effect: "reduceTerm",
        title: "A shorter term",
        text: "Keep the repayment; the mortgage ends sooner.",
    },
    {
        effect: "reducePayment",
        title: "A lower payment",
        text: "Keep the end date; the repayment falls.",
    },
] as const;

/** The plan's lump sum taken both ways, side by side. */
export function LumpSumChoice({
    facts,
    plan,
    settings,
}: {
    facts: MortgageFacts;
    plan: PlanState;
    settings: PlanSettings;
}) {
    const both = useMemo(
        () => compareLumpSumEffects(facts, settings, plan.today),
        [facts, settings, plan.today],
    );

    return (
        <Section
            title="Shorter term or lower payment"
            description={
                plan.result.lumpSumApplied > 0
                    ? `The same ${euro(plan.result.lumpSumApplied)} lump sum, both ways. Overpayments after it shorten the term either way.`
                    : "The plan pays no lump sum, so there is nothing to choose yet."
            }
        >
            {plan.result.lumpSumApplied > 0 && (
                <ul className="grid gap-4 sm:grid-cols-2">
                    {OPTIONS.map((option) => {
                        const outcome = both[option.effect];
                        const chosen =
                            plan.settings.lumpSumEffect === option.effect;
                        return (
                            <li
                                key={option.effect}
                                aria-label={option.title}
                                data-chosen={chosen}
                                className="flex flex-col gap-3 rounded-xl border p-4 data-[chosen=true]:border-primary/60 data-[chosen=true]:bg-primary/5"
                            >
                                <div className="flex flex-wrap items-center gap-2">
                                    <h3 className="font-medium">
                                        {option.title}
                                    </h3>
                                    {chosen && (
                                        <Badge tone="primary">
                                            In the plan
                                        </Badge>
                                    )}
                                </div>
                                <p className="text-xs text-muted-foreground">
                                    {option.text}
                                </p>
                                <dl className="grid grid-cols-3 gap-2 text-sm tabular-nums">
                                    <div>
                                        <dt className="text-xs text-muted-foreground">
                                            Repayment
                                        </dt>
                                        <dd className="font-medium">
                                            {outcome.paymentAfterRefix > 0
                                                ? euroPrecise(
                                                      outcome.paymentAfterRefix,
                                                  )
                                                : "Paid off"}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt className="text-xs text-muted-foreground">
                                            Mortgage-free
                                        </dt>
                                        <dd className="font-medium">
                                            {describeMonth(
                                                facts,
                                                outcome.payoffMonth,
                                            )}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt className="text-xs text-muted-foreground">
                                            Interest
                                        </dt>
                                        <dd className="font-medium">
                                            {euro(outcome.totalInterest)}
                                        </dd>
                                    </div>
                                </dl>
                                {!chosen && (
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className="mt-auto self-start"
                                        onClick={() =>
                                            plan.update({
                                                lumpSumEffect: option.effect,
                                            })
                                        }
                                    >
                                        Take it this way
                                    </Button>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
        </Section>
    );
}
