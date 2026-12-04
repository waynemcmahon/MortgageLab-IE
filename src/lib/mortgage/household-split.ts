/**
 * Splitting housing costs between the people who share them.
 *
 * An income-based split looks fair on the day it is agreed and drifts as
 * incomes change. These functions put the agreed arrangement next to what a
 * strictly proportional split would be, and show what each person is left with
 * when an income moves.
 *
 * Amounts are unit-agnostic, per month.
 */

export interface HouseholdMember {
    id: string;
    label: string;
    netMonthlyIncome: number;
    /**
     * A fixed monthly contribution, when one has been agreed. Members without
     * one share whatever is left in proportion to income.
     */
    fixedContribution?: number;
    /** Personal monthly commitments outside the shared costs. */
    otherCommitments?: number;
}

export interface MemberShare {
    id: string;
    label: string;
    netMonthlyIncome: number;
    /** Share of household income, as a percentage. */
    incomeSharePercent: number;
    /** What a strictly income-proportional split would have them pay. */
    proportionalShare: number;
    /** What they pay under the arrangement as agreed. */
    contribution: number;
    /** Positive when they pay more than their proportional share. */
    overProportional: number;
    /** Contribution as a share of their own net income. */
    costToIncomePercent: number;
    /** Income left after the contribution and personal commitments. */
    leftOver: number;
}

export interface HouseholdSplit {
    totalCost: number;
    totalIncome: number;
    members: MemberShare[];
    /** True when every member can cover their contribution from income. */
    affordable: boolean;
}

/**
 * Split a monthly cost across a household.
 *
 * Fixed contributions are honoured first and capped at the total; the rest is
 * shared by income among the members without one. With no income at all among
 * those members the remainder is split evenly.
 */
export function splitHouseholdCosts(
    totalCost: number,
    members: HouseholdMember[],
): HouseholdSplit {
    const totalIncome = members.reduce(
        (sum, member) => sum + member.netMonthlyIncome,
        0,
    );

    const fixedTotal = Math.min(
        totalCost,
        members.reduce(
            (sum, member) => sum + (member.fixedContribution ?? 0),
            0,
        ),
    );
    const remainder = totalCost - fixedTotal;
    const flexible = members.filter(
        (member) => member.fixedContribution === undefined,
    );
    const flexibleIncome = flexible.reduce(
        (sum, member) => sum + member.netMonthlyIncome,
        0,
    );

    const shares = members.map((member) => {
        const incomeShare =
            totalIncome > 0
                ? member.netMonthlyIncome / totalIncome
                : 1 / members.length;
        const proportionalShare = totalCost * incomeShare;

        let contribution: number;
        if (member.fixedContribution !== undefined) {
            contribution = Math.min(member.fixedContribution, totalCost);
        } else if (flexibleIncome > 0) {
            contribution =
                remainder * (member.netMonthlyIncome / flexibleIncome);
        } else {
            contribution =
                flexible.length > 0 ? remainder / flexible.length : 0;
        }

        return {
            id: member.id,
            label: member.label,
            netMonthlyIncome: member.netMonthlyIncome,
            incomeSharePercent: incomeShare * 100,
            proportionalShare,
            contribution,
            overProportional: contribution - proportionalShare,
            costToIncomePercent:
                member.netMonthlyIncome > 0
                    ? (contribution / member.netMonthlyIncome) * 100
                    : contribution > 0
                      ? Number.POSITIVE_INFINITY
                      : 0,
            leftOver:
                member.netMonthlyIncome -
                contribution -
                (member.otherCommitments ?? 0),
        };
    });

    return {
        totalCost,
        totalIncome,
        members: shares,
        affordable: shares.every((share) => share.leftOver >= 0),
    };
}

export interface IncomeScenario {
    label: string;
    /** Net monthly income by member id. Members left out keep their income. */
    incomes: Record<string, number>;
}

export interface IncomeScenarioOutcome {
    label: string;
    /** The agreed arrangement, unchanged, under the new incomes. */
    asAgreed: HouseholdSplit;
    /** A strictly income-proportional split under the new incomes. */
    proportional: HouseholdSplit;
}

/**
 * Rerun the split under changed incomes, both as agreed and re-proportioned.
 *
 * Keeping a fixed contribution when the income behind it falls is where an
 * arrangement breaks, so both versions are shown side by side.
 */
export function assessIncomeScenarios(
    totalCost: number,
    members: HouseholdMember[],
    scenarios: IncomeScenario[],
): IncomeScenarioOutcome[] {
    return scenarios.map((scenario) => {
        const adjusted = members.map((member) => ({
            ...member,
            netMonthlyIncome:
                scenario.incomes[member.id] ?? member.netMonthlyIncome,
        }));

        return {
            label: scenario.label,
            asAgreed: splitHouseholdCosts(totalCost, adjusted),
            proportional: splitHouseholdCosts(
                totalCost,
                adjusted.map(({ fixedContribution: _fixed, ...rest }) => rest),
            ),
        };
    });
}
