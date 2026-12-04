/**
 * Change notifications for localStorage keys. The browser's `storage` event
 * only fires in *other* tabs, so writes here also raise a same-page event:
 * islands on one page (the header's lock button, a page's gate) stay in step.
 */

const EVENT = "local-storage-change";

export function notifyStorageChange(key: string): void {
    window.dispatchEvent(new CustomEvent(EVENT, { detail: key }));
}

/** Call `listener` whenever `key` changes, in this tab or another. */
export function onStorageChange(key: string, listener: () => void): () => void {
    const local = (event: Event) => {
        if ((event as CustomEvent<string>).detail === key) listener();
    };
    // `key` is null when another tab clears all of storage.
    const other = (event: StorageEvent) => {
        if (event.key === key || event.key === null) listener();
    };

    window.addEventListener(EVENT, local);
    window.addEventListener("storage", other);
    return () => {
        window.removeEventListener(EVENT, local);
        window.removeEventListener("storage", other);
    };
}

/** The raw stored value, or `null`. Never throws. */
export function readStorage(key: string): string | null {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}
