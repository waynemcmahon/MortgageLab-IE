/** localStorage key for the theme. Layout.astro's inline script reads it too. */
export const THEME_STORAGE_KEY = "theme";

export type ThemePreference = "dark" | "light";

export function getStoredTheme(): ThemePreference | null {
    if (typeof window === "undefined") return null;
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    return stored === "dark" || stored === "light" ? stored : null;
}

export function saveTheme(theme: ThemePreference): void {
    if (typeof window === "undefined") return;
    localStorage.setItem(THEME_STORAGE_KEY, theme);
}
