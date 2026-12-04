/**
 * Persistence for the household's plan settings (`schemas/plan.ts`).
 *
 * Stored under its own key with a version, and validated on load: anything
 * stale or malformed falls back to the defaults the caller derives from the
 * scenario, rather than feeding a planner half a plan.
 */

import { type PlanSettings, PlanSettingsSchema } from "@/lib/schemas/plan";
import { notifyStorageChange, readStorage } from "./events";

export const PLAN_STORAGE_KEY = "plan-settings";
const VERSION = 1;

/** Settings from their stored form, or `defaults` when they do not validate. */
export function parsePlanSettings(
    raw: string | null,
    defaults: PlanSettings,
): PlanSettings {
    if (!raw) return defaults;
    try {
        const stored = JSON.parse(raw);
        if (stored?.v !== VERSION) return defaults;
        const parsed = PlanSettingsSchema.safeParse(stored.settings);
        return parsed.success ? parsed.data : defaults;
    } catch {
        return defaults;
    }
}

export function loadPlanSettings(defaults: PlanSettings): PlanSettings {
    if (typeof window === "undefined") return defaults;
    return parsePlanSettings(readStorage(PLAN_STORAGE_KEY), defaults);
}

export function savePlanSettings(settings: PlanSettings): void {
    if (typeof window === "undefined") return;
    try {
        localStorage.setItem(
            PLAN_STORAGE_KEY,
            JSON.stringify({ v: VERSION, settings }),
        );
    } catch {
        // Ignore storage errors
    }
    notifyStorageChange(PLAN_STORAGE_KEY);
}

export function clearPlanSettings(): void {
    if (typeof window === "undefined") return;
    try {
        localStorage.removeItem(PLAN_STORAGE_KEY);
    } catch {
        // Ignore storage errors
    }
    notifyStorageChange(PLAN_STORAGE_KEY);
}
