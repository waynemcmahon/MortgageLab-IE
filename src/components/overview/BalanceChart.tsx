import {
    CartesianGrid,
    Line,
    LineChart,
    ReferenceLine,
    XAxis,
    YAxis,
} from "recharts";
import {
    type ChartConfig,
    ChartContainer,
    ChartTooltip,
} from "@/components/ui/chart";
import type { BalanceChartPoint } from "@/lib/plan/describe";
import { euro } from "@/lib/scenario/format";
import { cn } from "@/lib/utils/cn";
import { formatCurrencyShort } from "@/lib/utils/currency";

const config = {
    baseline: { label: "Doing nothing", color: "var(--muted-foreground)" },
    plan: { label: "Your plan", color: "var(--primary)" },
} satisfies ChartConfig;

function Swatch({ dashed, color }: { dashed?: boolean; color: string }) {
    return (
        <span
            aria-hidden
            className={cn(
                "inline-block w-5 shrink-0 border-t-2",
                dashed && "border-dashed",
            )}
            style={{ borderColor: color }}
        />
    );
}

function TooltipContent({
    active,
    payload,
    label,
}: {
    active?: boolean;
    payload?: Array<{ payload: BalanceChartPoint }>;
    label?: string;
}) {
    const point = payload?.[0]?.payload;
    if (!active || !point) return null;

    return (
        <div className="grid gap-1 rounded-lg border bg-background px-3 py-2 text-xs shadow-lg">
            <p className="font-medium">{label}</p>
            <p className="flex items-center gap-2">
                <Swatch color={config.plan.color} />
                <span className="text-muted-foreground">
                    {config.plan.label}
                </span>
                <span className="ml-auto pl-3 font-medium tabular-nums">
                    {euro(point.plan)}
                </span>
            </p>
            <p className="flex items-center gap-2">
                <Swatch dashed color={config.baseline.color} />
                <span className="text-muted-foreground">
                    {config.baseline.label}
                </span>
                <span className="ml-auto pl-3 font-medium tabular-nums">
                    {euro(point.baseline)}
                </span>
            </p>
        </div>
    );
}

/** Balance year by year: the plan against doing nothing. */
export function BalanceChart({
    points,
    refixLabel,
}: {
    points: BalanceChartPoint[];
    refixLabel?: string;
}) {
    return (
        <figure className="space-y-3">
            <figcaption className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
                <span className="font-medium">Balance owed</span>
                <span className="flex items-center gap-2 text-muted-foreground">
                    <Swatch color={config.plan.color} />
                    {config.plan.label}
                </span>
                <span className="flex items-center gap-2 text-muted-foreground">
                    <Swatch dashed color={config.baseline.color} />
                    {config.baseline.label}
                </span>
            </figcaption>
            <ChartContainer
                config={config}
                className="aspect-auto h-56 w-full sm:h-64"
            >
                <LineChart
                    data={points}
                    margin={{ top: 20, right: 8, bottom: 0, left: 0 }}
                >
                    <CartesianGrid vertical={false} strokeDasharray="3 3" />
                    <XAxis
                        dataKey="label"
                        tickLine={false}
                        axisLine={false}
                        minTickGap={24}
                    />
                    <YAxis
                        tickFormatter={formatCurrencyShort}
                        tickLine={false}
                        axisLine={false}
                        width={56}
                    />
                    {refixLabel && (
                        <ReferenceLine
                            x={refixLabel}
                            stroke="var(--border)"
                            strokeWidth={2}
                            label={{
                                value: "Refix",
                                position: "top",
                                fill: "var(--muted-foreground)",
                                fontSize: 11,
                            }}
                        />
                    )}
                    <ChartTooltip content={<TooltipContent />} />
                    <Line
                        dataKey="baseline"
                        stroke="var(--color-baseline)"
                        strokeWidth={2}
                        strokeDasharray="4 3"
                        dot={false}
                        isAnimationActive={false}
                    />
                    <Line
                        dataKey="plan"
                        stroke="var(--color-plan)"
                        strokeWidth={2}
                        dot={false}
                        isAnimationActive={false}
                    />
                </LineChart>
            </ChartContainer>
            <details className="text-sm">
                <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                    Show as a table
                </summary>
                <div className="mt-2 max-h-72 overflow-auto rounded-md border">
                    <table className="w-full text-sm">
                        <thead className="sticky top-0 bg-muted text-left">
                            <tr>
                                <th className="px-3 py-1.5 font-medium">
                                    End of
                                </th>
                                <th className="px-3 py-1.5 text-right font-medium">
                                    {config.plan.label}
                                </th>
                                <th className="px-3 py-1.5 text-right font-medium">
                                    {config.baseline.label}
                                </th>
                            </tr>
                        </thead>
                        <tbody className="tabular-nums">
                            {points.map((point) => (
                                <tr key={point.month} className="border-t">
                                    <td className="px-3 py-1.5">
                                        {point.label}
                                    </td>
                                    <td className="px-3 py-1.5 text-right">
                                        {euro(point.plan)}
                                    </td>
                                    <td className="px-3 py-1.5 text-right">
                                        {euro(point.baseline)}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </details>
        </figure>
    );
}
