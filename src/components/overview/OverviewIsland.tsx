import { ScenarioGate } from "@/components/scenario/ScenarioGate";
import type { EncryptedScenario } from "@/lib/scenario/crypto";
import { Overview } from "./Overview";

export function OverviewIsland({
    encrypted,
}: {
    encrypted: EncryptedScenario | null;
}) {
    return (
        <ScenarioGate encrypted={encrypted}>
            <Overview />
        </ScenarioGate>
    );
}
