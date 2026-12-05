import { type ReactNode, useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils/cn";
import { formatNumberInput, parseNumberInput } from "@/lib/utils/currency";

interface NumberFieldProps {
    label: string;
    /** One line on what the figure means, when the label is not enough. */
    hint?: ReactNode;
    unit: "euro" | "percent" | "years";
    value: number | null;
    /** Called as the reader types, with valid values only. */
    onChange: (value: number) => void;
    /** Allow the field to be emptied, which calls this instead. */
    onClear?: () => void;
    min?: number;
    max?: number;
    /** Adds a slider over this range; it stretches to fit a larger value. */
    slider?: { min: number; max: number; step: number };
    placeholder?: string;
    className?: string;
}

/**
 * A labelled euro or percent field that updates as the reader types. What is
 * typed stays as typed while the field has focus; a value outside `min` to
 * `max`, or one that does not read as a number, is flagged and not passed on,
 * and the field shows the last good value again when it loses focus.
 */
export function NumberField({
    label,
    hint,
    unit,
    value,
    onChange,
    onClear,
    min = 0,
    max = Number.POSITIVE_INFINITY,
    slider,
    placeholder,
    className,
}: NumberFieldProps) {
    const id = useId();
    const hintId = `${id}-hint`;
    const [draft, setDraft] = useState<string | null>(null);
    const decimals = unit === "percent" ? 2 : 0;
    const suffix =
        unit === "percent" ? "%" : unit === "years" ? "years" : undefined;
    const shown =
        draft ?? (value === null ? "" : formatNumberInput(value, decimals));
    const parsed = draft === null ? value : parseNumberInput(draft);
    const invalid =
        draft !== null &&
        !(draft.trim() === "" && onClear) &&
        (parsed === undefined ||
            parsed === null ||
            parsed < min ||
            parsed > max);

    const handleText = (text: string) => {
        setDraft(text);
        if (text.trim() === "" && onClear) {
            onClear();
            return;
        }
        const next = parseNumberInput(text);
        if (next !== undefined && next >= min && next <= max) onChange(next);
    };

    return (
        <div className={cn("space-y-2", className)}>
            <Label htmlFor={id}>{label}</Label>
            {hint && (
                <p id={hintId} className="text-xs text-muted-foreground">
                    {hint}
                </p>
            )}
            <div className="flex items-center gap-4">
                <div className="relative w-36 shrink-0">
                    {unit === "euro" && (
                        <span
                            aria-hidden
                            className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground"
                        >
                            €
                        </span>
                    )}
                    <Input
                        id={id}
                        inputMode="decimal"
                        autoComplete="off"
                        value={shown}
                        placeholder={placeholder}
                        aria-describedby={hint ? hintId : undefined}
                        aria-invalid={invalid || undefined}
                        onFocus={() => setDraft(shown)}
                        onBlur={() => setDraft(null)}
                        onChange={(event) => handleText(event.target.value)}
                        className={cn(
                            "text-right tabular-nums",
                            unit === "euro" && "pl-7",
                            unit === "percent" && "pr-7",
                            unit === "years" && "pr-14",
                        )}
                    />
                    {suffix && (
                        <span
                            aria-hidden
                            className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground"
                        >
                            {suffix}
                        </span>
                    )}
                </div>
                {slider && (
                    <Slider
                        thumbLabel={label}
                        min={slider.min}
                        max={Math.max(slider.max, value ?? 0)}
                        step={slider.step}
                        value={[Math.max(slider.min, value ?? slider.min)]}
                        onValueChange={([next]) => {
                            setDraft(null);
                            onChange(next);
                        }}
                    />
                )}
            </div>
        </div>
    );
}

/** A choice between a few options, as a labelled row of radio buttons. */
export function ChoiceField<T extends string>({
    label,
    hint,
    value,
    options,
    onChange,
}: {
    label: string;
    hint?: ReactNode;
    value: T;
    options: Array<{ value: T; label: string }>;
    onChange: (value: T) => void;
}) {
    const id = useId();
    return (
        <fieldset
            className="space-y-2"
            aria-describedby={hint ? `${id}-hint` : undefined}
        >
            <legend className="text-sm font-medium">{label}</legend>
            {hint && (
                <p id={`${id}-hint`} className="text-xs text-muted-foreground">
                    {hint}
                </p>
            )}
            <div className="inline-flex flex-wrap rounded-md border p-0.5">
                {options.map((option) => (
                    <label
                        key={option.value}
                        className={cn(
                            "cursor-pointer rounded px-3 py-1.5 text-sm transition-colors has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50",
                            option.value === value
                                ? "bg-primary text-primary-foreground"
                                : "text-muted-foreground hover:bg-accent hover:text-foreground",
                        )}
                    >
                        <input
                            type="radio"
                            name={id}
                            value={option.value}
                            checked={option.value === value}
                            onChange={() => onChange(option.value)}
                            className="sr-only"
                        />
                        {option.label}
                    </label>
                ))}
            </div>
        </fieldset>
    );
}
