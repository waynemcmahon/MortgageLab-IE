import { ScenarioGate } from "@/components/scenario/ScenarioGate";
import type { EncryptedScenario } from "@/lib/scenario/crypto";
import { Refix } from "./Refix";

export function RefixIsland({
    encrypted,
}: {
    encrypted: EncryptedScenario | null;
}) {
    return (
        <ScenarioGate encrypted={encrypted}>
            <Refix />
        </ScenarioGate>
    );
}
