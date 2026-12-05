import { ScenarioGate } from "@/components/scenario/ScenarioGate";
import type { EncryptedScenario } from "@/lib/scenario/crypto";
import { Payoff } from "./Payoff";

export function PayoffIsland({
    encrypted,
}: {
    encrypted: EncryptedScenario | null;
}) {
    return (
        <ScenarioGate encrypted={encrypted}>
            <Payoff />
        </ScenarioGate>
    );
}
