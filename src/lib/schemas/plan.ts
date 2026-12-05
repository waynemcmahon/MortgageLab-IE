import { z } from "zod";

/**
 * The household's plan for paying the mortgage off: what is saved during the
 * fix, what goes in as a lump sum when it ends, and what is overpaid after.
 *
 * Held in this browser's localStorage (`lib/storage/plan.ts`) and seeded from
 * the scenario (`lib/plan/settings.ts`). Amounts in euros, rates as
 * percentages.
 */

export const HouseValueSchema = z.discriminatedUnion("mode", [
    /** A valuation expected at the refix. */
    z.object({ mode: z.literal("value"), value: z.number().positive() }),
    /** Annual growth from the purchase price to the refix. */
    z.object({
        mode: z.literal("growth"),
        annualPercent: z.number().min(-50).max(50),
    }),
]);
export type HouseValue = z.infer<typeof HouseValueSchema>;

export const PlanSettingsSchema = z.object({
    /** Cash available now to put toward the mortgage. */
    reserve: z.number().nonnegative(),
    /** Saved each month for the rest of the fix; joins the lump sum. */
    monthlySaving: z.number().nonnegative(),
    /**
     * Paid in each month for the rest of the fix. Capped by the fee-free
     * allowance; whatever the allowance turns away stays as cash and joins
     * the lump sum.
     */
    monthlyOverpaymentDuringFix: z.number().nonnegative(),
    /**
     * Paid in when the fix ends. `null` pays in everything available: the
     * reserve, what was saved, and anything the allowance turned away.
     */
    lumpSum: z.number().nonnegative().nullable(),
    monthlyOverpaymentAfterFix: z.number().nonnegative(),
    /** The rate assumed after the fix. */
    rateAfterFix: z.number().positive(),
    /**
     * The rate assumed after the fix when the LTV target is reached, or
     * `null` to use `rateAfterFix` either way.
     */
    rateAtTarget: z.number().positive().nullable(),
    /** Whether the lump sum shortens the term or lowers the payment. */
    lumpSumEffect: z.enum(["reduceTerm", "reducePayment"]),
    houseValue: HouseValueSchema,
    /** LTV to reach at the refix, or `null` for none. */
    targetLtvPercent: z.number().min(1).max(100).nullable(),
});
export type PlanSettings = z.infer<typeof PlanSettingsSchema>;
