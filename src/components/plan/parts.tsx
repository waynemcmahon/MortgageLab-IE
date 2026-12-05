import { CircleAlert, CircleCheck, Info } from "lucide-react";
import type { ReactNode } from "react";
import {
    Card,
    CardAction,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils/cn";

/** A headline figure: label, value, and a line of context. */
export function Stat({
    label,
    value,
    detail,
}: {
    label: string;
    value: ReactNode;
    detail?: ReactNode;
}) {
    return (
        <div className="min-w-0 rounded-xl border bg-card p-4 shadow-sm">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="mt-1 text-xl font-semibold tracking-tight tabular-nums sm:text-2xl">
                {value}
            </p>
            {detail && (
                <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
            )}
        </div>
    );
}

/** A titled card for one section of a page, with an optional link or button. */
export function Section({
    title,
    description,
    action,
    className,
    children,
}: {
    title: string;
    description?: ReactNode;
    action?: ReactNode;
    className?: string;
    children: ReactNode;
}) {
    const id = `section-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
    return (
        <Card
            role="region"
            className={cn("min-w-0 gap-4", className)}
            aria-labelledby={id}
        >
            <CardHeader>
                <CardTitle>
                    <h2 id={id} className="text-base font-semibold">
                        {title}
                    </h2>
                </CardTitle>
                {description && (
                    <CardDescription>{description}</CardDescription>
                )}
                {action && <CardAction>{action}</CardAction>}
            </CardHeader>
            <CardContent>{children}</CardContent>
        </Card>
    );
}

/** Label-value rows. */
export function FactList({
    rows,
}: {
    rows: Array<{ label: string; value: ReactNode; detail?: ReactNode }>;
}) {
    return (
        <dl className="divide-y text-sm">
            {rows.map((row) => (
                <div
                    key={row.label}
                    className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 first:pt-0 last:pb-0"
                >
                    <dt className="text-muted-foreground">{row.label}</dt>
                    <dd className="text-right font-medium tabular-nums">
                        {row.value}
                        {row.detail && (
                            <span className="block text-xs font-normal text-muted-foreground">
                                {row.detail}
                            </span>
                        )}
                    </dd>
                </div>
            ))}
        </dl>
    );
}

/** A page's title, a line on what it is for, and page-wide actions. */
export function PageHeader({
    title,
    description,
    actions,
}: {
    title: string;
    description: ReactNode;
    actions?: ReactNode;
}) {
    return (
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div className="max-w-2xl space-y-1">
                <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                    {title}
                </h1>
                <p className="text-muted-foreground">{description}</p>
            </div>
            {actions && <div className="flex gap-2">{actions}</div>}
        </header>
    );
}

/** A sentence that matters, flagged as good news or as a warning. */
export function Callout({
    tone,
    children,
}: {
    tone: "good" | "warning" | "info";
    children: ReactNode;
}) {
    const Icon =
        tone === "good" ? CircleCheck : tone === "warning" ? CircleAlert : Info;
    return (
        <p className="flex items-start gap-2 rounded-md border bg-muted/40 p-3 text-sm">
            <Icon
                aria-hidden
                className={cn(
                    "mt-0.5 size-4 shrink-0",
                    tone === "good" && "text-primary",
                    tone === "warning" && "text-destructive",
                    tone === "info" && "text-muted-foreground",
                )}
            />
            <span>{children}</span>
        </p>
    );
}

/** A short marker beside a heading or a figure: words, never colour alone. */
export function Badge({
    tone = "neutral",
    children,
}: {
    tone?: "neutral" | "primary";
    children: ReactNode;
}) {
    return (
        <span
            className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
                tone === "primary"
                    ? "border-primary/50 bg-primary/10 text-foreground"
                    : "text-muted-foreground",
            )}
        >
            {children}
        </span>
    );
}
