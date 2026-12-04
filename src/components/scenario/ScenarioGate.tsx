import { createContext, type ReactNode, useContext } from "react";
import { type StoredScenario, useStoredScenario } from "@/hooks/use-scenario";
import type { EncryptedScenario } from "@/lib/scenario/crypto";
import { UnlockCard } from "./UnlockCard";

export type ReadyScenario = Extract<StoredScenario, { status: "ready" }>;

const ScenarioContext = createContext<ReadyScenario | null>(null);

/** The unlocked scenario. Only for components rendered inside a `ScenarioGate`. */
export function useScenario(): ReadyScenario {
    const scenario = useContext(ScenarioContext);
    if (!scenario) {
        throw new Error("useScenario must be used inside a ScenarioGate");
    }
    return scenario;
}

interface ScenarioGateProps {
    /** The scenario published with the build, from `getPublishedScenario()`. */
    encrypted: EncryptedScenario | null;
    children: ReactNode;
}

/**
 * Renders the page once a scenario is in this browser, and the unlock card
 * until then. Every page wraps its content in one.
 */
export function ScenarioGate({ encrypted, children }: ScenarioGateProps) {
    const stored = useStoredScenario();

    if (stored.status === "loading") {
        return <div aria-busy="true" className="min-h-64" />;
    }
    if (stored.status === "locked") {
        return (
            <UnlockCard encrypted={encrypted} storedErrors={stored.errors} />
        );
    }
    return (
        <ScenarioContext.Provider value={stored}>
            {children}
        </ScenarioContext.Provider>
    );
}
