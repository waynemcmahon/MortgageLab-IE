import { FileUp, KeyRound, Lock } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { storeScenario } from "@/hooks/use-scenario";
import { decryptScenario, type EncryptedScenario } from "@/lib/scenario/crypto";

interface UnlockCardProps {
    encrypted: EncryptedScenario | null;
    /** Why a stored scenario could not be used, if it could not. */
    storedErrors?: string[];
}

/**
 * Asks for the password of the scenario published with the site, or for a
 * scenario file when none was published (and as a quiet fallback when one
 * was). Whatever opens is stored for every page.
 */
export function UnlockCard({ encrypted, storedErrors }: UnlockCardProps) {
    const [password, setPassword] = useState("");
    const [unlocking, setUnlocking] = useState(false);
    const [wrongPassword, setWrongPassword] = useState(false);
    const [errors, setErrors] = useState<string[] | undefined>(storedErrors);
    const fileInput = useRef<HTMLInputElement>(null);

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
        const result = storeScenario(decrypted);
        if (!result.ok) setErrors(result.errors);
    };

    const onFile = async (file: File | undefined) => {
        if (!file) return;
        const result = storeScenario(await file.text());
        if (!result.ok) setErrors(result.errors);
        if (fileInput.current) fileInput.current.value = "";
    };

    return (
        <Card className="mx-auto max-w-lg">
            <CardHeader>
                <CardTitle>
                    <h1 className="flex items-center gap-2 text-xl">
                        <Lock className="size-5 text-primary" aria-hidden />
                        {encrypted ? "Unlock your plan" : "Load your scenario"}
                    </h1>
                </CardTitle>
                <CardDescription>
                    {encrypted
                        ? "Your mortgage figures are saved with this site, encrypted. Enter the password to open them."
                        : "Load your scenario file to see your mortgage."}
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
                {encrypted && (
                    <form
                        className="space-y-2"
                        onSubmit={(event) => {
                            event.preventDefault();
                            unlock();
                        }}
                    >
                        <label
                            htmlFor="scenario-password"
                            className="text-sm font-medium"
                        >
                            Password
                        </label>
                        <div className="flex gap-2">
                            <Input
                                id="scenario-password"
                                type="password"
                                autoComplete="current-password"
                                value={password}
                                onChange={(event) =>
                                    setPassword(event.target.value)
                                }
                                aria-invalid={wrongPassword}
                                aria-describedby={
                                    wrongPassword ? "password-error" : undefined
                                }
                            />
                            <Button
                                type="submit"
                                disabled={!password || unlocking}
                            >
                                <KeyRound />
                                {unlocking ? "Unlocking…" : "Unlock"}
                            </Button>
                        </div>
                        {wrongPassword && (
                            <p
                                id="password-error"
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
                    aria-label="Scenario file"
                    onChange={(event) => onFile(event.target.files?.[0])}
                />
                <Button
                    variant={encrypted ? "link" : "default"}
                    className={
                        encrypted ? "h-auto px-0 text-muted-foreground" : ""
                    }
                    onClick={() => fileInput.current?.click()}
                >
                    <FileUp />
                    {encrypted
                        ? "Load a scenario file instead"
                        : "Load scenario file"}
                </Button>

                {errors && (
                    <div
                        role="alert"
                        className="rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm"
                    >
                        <p className="font-medium">
                            That scenario could not be read.
                        </p>
                        <ul className="mt-2 list-disc space-y-1 pl-5">
                            {errors.map((error) => (
                                <li key={error}>{error}</li>
                            ))}
                        </ul>
                    </div>
                )}

                <p className="text-xs text-muted-foreground">
                    The figures are read and kept in this browser only. Nothing
                    is uploaded, and Lock removes them from this device.
                </p>
            </CardContent>
        </Card>
    );
}
