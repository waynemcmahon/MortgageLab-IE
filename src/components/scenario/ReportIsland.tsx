import { ChevronDown, Download, FileUp, RotateCcw } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
    Collapsible,
    CollapsibleContent,
    CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { storeScenario } from "@/hooks/use-scenario";
import type { EncryptedScenario } from "@/lib/scenario/crypto";
import { loadScenario } from "@/lib/scenario/load";
import { ReportView } from "./ReportView";
import { ScenarioGate, useScenario } from "./ScenarioGate";

function download(filename: string, content: string, type: string) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
}

function ErrorList({ errors }: { errors: string[] }) {
    return (
        <div
            role="alert"
            className="rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm"
        >
            <p className="font-medium">That scenario could not be read.</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
                {errors.map((error) => (
                    <li key={error}>{error}</li>
                ))}
            </ul>
        </div>
    );
}

/** Replace the scenario: edit its JSON or load another file. */
function Advanced({ text }: { text: string }) {
    const [draft, setDraft] = useState(text);
    const [errors, setErrors] = useState<string[]>();
    const fileInput = useRef<HTMLInputElement>(null);

    const apply = (next: string) => {
        const result = storeScenario(next);
        setErrors(result.ok ? undefined : result.errors);
        if (result.ok) setDraft(next);
    };

    return (
        <Collapsible className="rounded-md border">
            <CollapsibleTrigger className="group flex w-full items-center justify-between px-4 py-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring">
                Advanced: change the scenario
                <ChevronDown
                    className="size-4 transition-transform group-data-[state=open]:rotate-180"
                    aria-hidden
                />
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-3 border-t p-4">
                <p className="text-sm text-muted-foreground">
                    Changes are kept in this browser only, and replace the plan
                    settings saved here.
                </p>
                <input
                    ref={fileInput}
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    aria-label="Scenario file"
                    onChange={async (event) => {
                        const file = event.target.files?.[0];
                        if (file) apply(await file.text());
                        event.target.value = "";
                    }}
                />
                <Button
                    variant="outline"
                    onClick={() => fileInput.current?.click()}
                >
                    <FileUp />
                    Load a different file
                </Button>
                <textarea
                    aria-label="Scenario JSON"
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    spellCheck={false}
                    className="h-96 w-full rounded-md border bg-background p-3 font-mono text-xs"
                />
                <div className="flex flex-wrap gap-2">
                    <Button onClick={() => apply(draft)}>
                        <RotateCcw />
                        Update the report
                    </Button>
                    <Button variant="ghost" onClick={() => setDraft(text)}>
                        Discard changes
                    </Button>
                </div>
                {errors && <ErrorList errors={errors} />}
            </CollapsibleContent>
        </Collapsible>
    );
}

function Report() {
    const { text } = useScenario();
    const result = useMemo(() => loadScenario(text), [text]);

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="space-y-1">
                    <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                        Full report
                    </h1>
                    <p className="text-muted-foreground">
                        Every analysis the scenario supports, end to end.
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    {result.ok && (
                        <Button
                            variant="outline"
                            onClick={() =>
                                download(
                                    "scenario-report.md",
                                    result.report,
                                    "text/markdown",
                                )
                            }
                        >
                            <Download />
                            Report
                        </Button>
                    )}
                    <Button
                        variant="outline"
                        onClick={() =>
                            download(
                                "scenario.local.json",
                                text,
                                "application/json",
                            )
                        }
                    >
                        <Download />
                        Scenario
                    </Button>
                </div>
            </div>
            {result.ok ? (
                <ReportView markdown={result.report} />
            ) : (
                <ErrorList errors={result.errors} />
            )}
            <Advanced key={text} text={text} />
        </div>
    );
}

export function ReportIsland({
    encrypted,
}: {
    encrypted: EncryptedScenario | null;
}) {
    return (
        <ScenarioGate encrypted={encrypted}>
            <Report />
        </ScenarioGate>
    );
}
