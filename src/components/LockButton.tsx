import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useStoredValue } from "@/hooks/use-stored-value";
import {
    clearStoredScenario,
    SCENARIO_STORAGE_KEY,
} from "@/lib/storage/scenario";

/** Forget the scenario and plan in this browser. Shown only while unlocked. */
export function LockButton() {
    const stored = useStoredValue(SCENARIO_STORAGE_KEY);
    if (!stored) return null;

    return (
        <Button
            variant="ghost"
            size="sm"
            onClick={clearStoredScenario}
            title="Remove the figures from this browser"
            className="h-8"
        >
            <Lock className="h-4 w-4" aria-hidden />
            {/* Icon only where the header is tight with every page in it */}
            <span className="md:max-lg:sr-only">Lock</span>
        </Button>
    );
}
