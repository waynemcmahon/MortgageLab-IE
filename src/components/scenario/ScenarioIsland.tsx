import {
    Download,
    FileUp,
    KeyRound,
    Lock,
    RotateCcw,
    Trash2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { decryptScenario, type EncryptedScenario } from "@/lib/scenario/crypto";
import { loadScenario, type ScenarioLoadResult } from "@/lib/scenario/load";
import {
    clearStoredScenario,
    loadStoredScenario,
    saveStoredScenario,
} from "@/lib/storage/scenario";
import exampleScenario from "../../../scenarios/example.json";
import { ReportView } from "./ReportView";

function download(filename: string, content: string, type: string) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
}

interface ScenarioIslandProps {
    /**
     * A scenario published with the site, encrypted at build time. The page
     * only ever receives the ciphertext; the password unlocks it locally.
     */
    encrypted?: EncryptedScenario | null;
}

export function ScenarioIsland({ encrypted = null }: ScenarioIslandProps) {
    const [password, setPassword] = useState("");
    const [unlocking, setUnlocking] = useState(false);
    const [wrongPassword, setWrongPassword] = useState(false);
    const [text, setText] = useState<string | null>(null);
    const [draft, setDraft] = useState("");
    const [result, setResult] = useState<ScenarioLoadResult | null>(null);
    const [editing, setEditing] = useState(false);
    const fileInput = useRef<HTMLInputElement>(null);

    const apply = (next: string, persist = true) => {
        const loaded = loadScenario(next);
        setText(next);
        setDraft(next);
        setResult(loaded);
        // Only keep what parses, so a broken paste never replaces a good file.
        if (persist && loaded.ok) saveStoredScenario(next);
    };

    // biome-ignore lint/correctness/useExhaustiveDependencies: runs once, on mount, to restore the stored scenario
    useEffect(() => {
        const stored = loadStoredScenario();
        if (stored) apply(stored, false);
    }, []);

    const onFile = async (file: File | undefined) => {
        if (!file) return;
        apply(await file.text());
        if (fileInput.current) fileInput.current.value = "";
    };

    const unlock = async () => {
        if (!encrypted || !password) return;
        setUnlocking(true);
        setWrongPassword(false);
        const decrypted = await decryptScenario(encrypted, password);
        setUnlocking(false);

        if (decrypted === null) {
            setWrongPassword(true);
            return;
        }
        setPassword("");
        apply(decrypted);
    };

    const clear = () => {
        clearStoredScenario();
        setText(null);
        setDraft("");
        setResult(null);
        setEditing(false);
    };

    return (
        <div className="space-y-6">
            <Card>
                <CardHeader>
                    <CardTitle>Your scenario</CardTitle>
                    <CardDescription>
                        Load a scenario file to turn it into a payoff report.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                    <p className="flex items-start gap-2 text-sm text-muted-foreground">
                        <Lock className="mt-0.5 size-4 shrink-0" />
                        <span>
                            Your figures are read in this browser and kept in
                            this browser's storage. Nothing is uploaded, and
                            clearing it here removes it from this device.
                        </span>
                    </p>
                    {encrypted && !text && (
                        <form
                            className="space-y-2 rounded-md border bg-muted/30 p-4"
                            onSubmit={(event) => {
                                event.preventDefault();
                                unlock();
                            }}
                        >
                            <label
                                htmlFor="scenario-password"
                                className="text-sm font-medium"
                            >
                                A scenario is saved with this site. Enter its
                                password to open it.
                            </label>
                            <div className="flex flex-wrap gap-2">
                                <Input
                                    id="scenario-password"
                                    type="password"
                                    autoComplete="current-password"
                                    value={password}
                                    onChange={(event) =>
                                        setPassword(event.target.value)
                                    }
                                    className="max-w-xs"
                                    aria-invalid={wrongPassword}
                                />
                                <Button
                                    type="submit"
                                    disabled={!password || unlocking}
                                >
                                    <KeyRound />
                                    {unlocking ? "Opening…" : "Open"}
                                </Button>
                            </div>
                            {wrongPassword && (
                                <p
                                    role="alert"
                                    className="text-sm text-destructive"
                                >
                                    That password did not open it.
                                </p>
                            )}
                        </form>
                    )}
                    <input
                        ref={fileInput}
                        type="file"
                        accept="application/json,.json"
                        className="hidden"
                        onChange={(event) => onFile(event.target.files?.[0])}
                    />
                    <div className="flex flex-wrap gap-2">
                        <Button onClick={() => fileInput.current?.click()}>
                            <FileUp />
                            {text
                                ? "Load a different file"
                                : "Load scenario file"}
                        </Button>
                        {!text && (
                            <Button
                                variant="outline"
                                onClick={() =>
                                    apply(
                                        JSON.stringify(
                                            exampleScenario,
                                            null,
                                            2,
                                        ),
                                        false,
                                    )
                                }
                            >
                                Try the example
                            </Button>
                        )}
                        {text && (
                            <>
                                <Button
                                    variant="outline"
                                    onClick={() => setEditing((open) => !open)}
                                >
                                    {editing
                                        ? "Hide the figures"
                                        : "Edit the figures"}
                                </Button>
                                {result?.ok && (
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
                                <Button variant="ghost" onClick={clear}>
                                    <Trash2 />
                                    Clear
                                </Button>
                            </>
                        )}
                    </div>

                    {editing && (
                        <div className="space-y-2">
                            <textarea
                                aria-label="Scenario JSON"
                                value={draft}
                                onChange={(event) =>
                                    setDraft(event.target.value)
                                }
                                spellCheck={false}
                                className="h-96 w-full rounded-md border bg-background p-3 font-mono text-xs"
                            />
                            <div className="flex gap-2">
                                <Button onClick={() => apply(draft)}>
                                    <RotateCcw />
                                    Update the report
                                </Button>
                                <Button
                                    variant="ghost"
                                    onClick={() => setDraft(text ?? "")}
                                >
                                    Discard changes
                                </Button>
                            </div>
                        </div>
                    )}

                    {result && !result.ok && (
                        <div
                            role="alert"
                            className="rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm"
                        >
                            <p className="font-medium">
                                That scenario could not be read.
                            </p>
                            <ul className="mt-2 list-disc space-y-1 pl-5">
                                {result.errors.map((error) => (
                                    <li key={error}>{error}</li>
                                ))}
                            </ul>
                        </div>
                    )}
                </CardContent>
            </Card>

            {result?.ok && <ReportView markdown={result.report} />}
        </div>
    );
}
