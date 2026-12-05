import { ScenarioGate } from "@/components/scenario/ScenarioGate";
import type { EncryptedScenario } from "@/lib/scenario/crypto";
import { Savings } from "./Savings";

export function SavingsIsland({
    encrypted,
}: {
    encrypted: EncryptedScenario | null;
}) {
    return (
        <ScenarioGate encrypted={encrypted}>
            <Savings />
        </ScenarioGate>
    );
}
