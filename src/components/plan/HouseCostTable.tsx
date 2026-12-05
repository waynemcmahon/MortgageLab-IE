import type { HouseCost } from "@/lib/plan/facts";
import { euro } from "@/lib/scenario/format";

/** The repayment and each running cost, a month, with estimates marked. */
export function HouseCostTable({ cost }: { cost: HouseCost }) {
    return (
        <table className="w-full text-sm">
            <caption className="sr-only">Monthly cost of the house</caption>
            <tbody className="tabular-nums">
                <tr>
                    <th
                        scope="row"
                        className="py-1.5 text-left font-normal text-muted-foreground"
                    >
                        Mortgage repayment
                    </th>
                    <td className="py-1.5 text-right">{euro(cost.payment)}</td>
                </tr>
                {cost.lines.map((line) => (
                    <tr key={line.id} className="border-t">
                        <th
                            scope="row"
                            className="py-1.5 text-left font-normal text-muted-foreground"
                        >
                            {line.label}
                            {!line.confirmed && (
                                <span className="ml-2 rounded border border-dashed px-1.5 py-0.5 text-xs">
                                    estimate
                                </span>
                            )}
                        </th>
                        <td className="py-1.5 text-right">
                            {euro(line.monthly)}
                        </td>
                    </tr>
                ))}
                <tr className="border-t-2 font-semibold">
                    <th scope="row" className="py-2 text-left">
                        Each month
                    </th>
                    <td className="py-2 text-right">{euro(cost.total)}</td>
                </tr>
            </tbody>
        </table>
    );
}
