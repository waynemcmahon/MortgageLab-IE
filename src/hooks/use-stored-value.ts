import { useSyncExternalStore } from "react";
import { onStorageChange, readStorage } from "@/lib/storage/events";

/**
 * A localStorage value that follows changes from this page and other tabs.
 * `undefined` until the island hydrates (the server has no storage), then the
 * stored string or `null`.
 */
export function useStoredValue(key: string): string | null | undefined {
    return useSyncExternalStore(
        (listener) => onStorageChange(key, listener),
        () => readStorage(key),
        () => undefined,
    );
}
