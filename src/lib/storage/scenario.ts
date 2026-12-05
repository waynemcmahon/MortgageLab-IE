/**
 * Persistence for the personal scenario every page shows.
 *
 * The scenario holds real financial data, so it lives in this browser's
 * localStorage and nowhere else: it is never sent to a server, put in a URL or
 * bundled into the site.
 */

import { notifyStorageChange, readStorage } from "./events";
import { clearPlanSettings } from "./plan";

export const SCENARIO_STORAGE_KEY = "personal-scenario";

/** The stored scenario JSON, or `null` when none has been loaded. */
export function loadStoredScenario(): string | null {
    if (typeof window === "undefined") return null;
    return readStorage(SCENARIO_STORAGE_KEY);
}

/**
 * Store a scenario. A different scenario from the one stored drops the plan
 * settings, which were made for the old one.
 */
export function saveStoredScenario(text: string): void {
    if (typeof window === "undefined") return;
    if (loadStoredScenario() === text) return;
    try {
        clearPlanSettings();
        localStorage.setItem(SCENARIO_STORAGE_KEY, text);
    } catch {
        // Ignore storage errors
    }
    notifyStorageChange(SCENARIO_STORAGE_KEY);
}

/** Lock: forget the scenario and the plan settings in this browser. */
export function clearStoredScenario(): void {
    if (typeof window === "undefined") return;
    try {
        localStorage.removeItem(SCENARIO_STORAGE_KEY);
    } catch {
        // Ignore storage errors
    }
    clearPlanSettings();
    notifyStorageChange(SCENARIO_STORAGE_KEY);
}
