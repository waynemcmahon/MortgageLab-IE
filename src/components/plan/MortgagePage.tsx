import type { ReactNode } from "react";
import { useScenario } from "@/components/scenario/ScenarioGate";
import type { MortgageFacts } from "@/lib/plan/facts";
import type { Scenario } from "@/lib/schemas/scenario";

/**
 * A page about the mortgage: renders `children` with the scenario and its
 * loan, or says there is no loan when the scenario has no product. Only for
 * use inside a `ScenarioGate`.
 */
export function MortgagePage({
    title,
    children,
}: {
    title: string;
    children: (scenario: Scenario, facts: MortgageFacts) => ReactNode;
}) {
    const { scenario, facts } = useScenario();
    if (!facts) {
        return (
            <div className="space-y-2">
                <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
                <p className="text-muted-foreground">
                    This scenario has no mortgage product, so there is no loan
                    to show. Add one under <code>products</code>.
                </p>
            </div>
        );
    }
    return children(scenario, facts);
}
