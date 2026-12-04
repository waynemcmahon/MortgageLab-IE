import { ScenarioGate } from "@/components/scenario/ScenarioGate";
import type { EncryptedScenario } from "@/lib/scenario/crypto";
import { Household } from "./Household";

export function HouseholdIsland({
    encrypted,
}: {
    encrypted: EncryptedScenario | null;
}) {
    return (
        <ScenarioGate encrypted={encrypted}>
            <Household />
        </ScenarioGate>
    );
}
