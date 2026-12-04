/**
 * Persistence for the personal scenario shown on the /scenario page.
 *
 * The scenario holds real financial data, so it lives in this browser's
 * localStorage and nowhere else: it is never sent to a server, put in a URL or
 * bundled into the site.
 */

const STORAGE_KEY = "personal-scenario";

/** The stored scenario JSON, or `null` when none has been loaded. */
export function loadStoredScenario(): string | null {
    if (typeof window === "undefined") return null;
    try {
        return localStorage.getItem(STORAGE_KEY);
    } catch {
        return null;
    }
}

export function saveStoredScenario(text: string): void {
    if (typeof window === "undefined") return;
    try {
        localStorage.setItem(STORAGE_KEY, text);
    } catch {
        // Ignore storage errors
    }
}

export function clearStoredScenario(): void {
    if (typeof window === "undefined") return;
    try {
        localStorage.removeItem(STORAGE_KEY);
    } catch {
        // Ignore storage errors
    }
}
