import { beforeEach, describe, expect, it, vi } from "vitest";
import { getStoredTheme, saveTheme, THEME_STORAGE_KEY } from "../theme";

// Mock localStorage
const localStorageMock = (() => {
    let store: Record<string, string> = {};
    return {
        getItem: vi.fn((key: string) => store[key] ?? null),
        setItem: vi.fn((key: string, value: string) => {
            store[key] = value;
        }),
        removeItem: vi.fn((key: string) => {
            delete store[key];
        }),
        clear: () => {
            store = {};
        },
        get store() {
            return store;
        },
    };
})();

Object.defineProperty(global, "localStorage", { value: localStorageMock });

describe("theme storage", () => {
    beforeEach(() => {
        localStorageMock.clear();
        vi.clearAllMocks();
    });

    describe("getStoredTheme", () => {
        it("returns null when no theme is stored", () => {
            const result = getStoredTheme();
            expect(result).toBeNull();
        });

        it("returns 'dark' when dark theme is stored", () => {
            localStorageMock.store[THEME_STORAGE_KEY] = "dark";

            const result = getStoredTheme();

            expect(result).toBe("dark");
        });

        it("returns 'light' when light theme is stored", () => {
            localStorageMock.store[THEME_STORAGE_KEY] = "light";

            const result = getStoredTheme();

            expect(result).toBe("light");
        });

        it("returns null for invalid stored values", () => {
            localStorageMock.store[THEME_STORAGE_KEY] = "invalid";

            const result = getStoredTheme();

            expect(result).toBeNull();
        });

        it("returns null for empty string", () => {
            localStorageMock.store[THEME_STORAGE_KEY] = "";

            const result = getStoredTheme();

            expect(result).toBeNull();
        });

        it("returns null for 'system' (not a valid preference)", () => {
            localStorageMock.store[THEME_STORAGE_KEY] = "system";

            const result = getStoredTheme();

            expect(result).toBeNull();
        });
    });

    describe("saveTheme", () => {
        it("saves dark theme to localStorage", () => {
            saveTheme("dark");

            expect(localStorageMock.setItem).toHaveBeenCalledWith(
                THEME_STORAGE_KEY,
                "dark",
            );
            expect(localStorageMock.store[THEME_STORAGE_KEY]).toBe("dark");
        });

        it("saves light theme to localStorage", () => {
            saveTheme("light");

            expect(localStorageMock.setItem).toHaveBeenCalledWith(
                THEME_STORAGE_KEY,
                "light",
            );
            expect(localStorageMock.store[THEME_STORAGE_KEY]).toBe("light");
        });

        it("overwrites existing theme", () => {
            localStorageMock.store[THEME_STORAGE_KEY] = "light";

            saveTheme("dark");

            expect(localStorageMock.store[THEME_STORAGE_KEY]).toBe("dark");
        });
    });

    describe("roundtrip", () => {
        it("saves and retrieves dark theme correctly", () => {
            saveTheme("dark");
            const result = getStoredTheme();

            expect(result).toBe("dark");
        });

        it("saves and retrieves light theme correctly", () => {
            saveTheme("light");
            const result = getStoredTheme();

            expect(result).toBe("light");
        });
    });
});
