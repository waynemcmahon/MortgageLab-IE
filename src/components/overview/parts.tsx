import type { ReactNode } from "react";
import {
    Card,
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

/** A titled card for one section of a page. */
export function Section({
    title,
    description,
    className,
    children,
}: {
    title: string;
    description?: ReactNode;
    className?: string;
    children: ReactNode;
}) {
    const id = `section-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
    return (
        <Card
            role="region"
            className={cn("gap-4", className)}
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
