/**
 * Password-based encryption for a scenario published with the site.
 *
 * A static site cannot check a password: anything it ships is readable by
 * whoever asks for it. So a published scenario is encrypted at build time and
 * only the ciphertext is shipped; the password never leaves the browser and
 * the page decrypts locally. The protection is the password's strength, since
 * the ciphertext can be attacked offline - use a long random one.
 *
 * AES-256-GCM with a PBKDF2-SHA-256 key. Uses WebCrypto, so the same code runs
 * at build time and in the browser.
 */

export interface EncryptedScenario {
    v: 1;
    iterations: number;
    /** Base64. */
    salt: string;
    /** Base64. */
    iv: string;
    /** Base64 ciphertext, including the GCM authentication tag. */
    data: string;
}

const DEFAULT_ITERATIONS = 600_000;

const toBase64 = (bytes: Uint8Array): string => {
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
};

const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => {
    const binary = atob(text);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
};

async function deriveKey(
    password: string,
    salt: Uint8Array<ArrayBuffer>,
    iterations: number,
): Promise<CryptoKey> {
    const material = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(password),
        "PBKDF2",
        false,
        ["deriveKey"],
    );

    return crypto.subtle.deriveKey(
        { name: "PBKDF2", hash: "SHA-256", salt, iterations },
        material,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"],
    );
}

export async function encryptScenario(
    plaintext: string,
    password: string,
    iterations = DEFAULT_ITERATIONS,
): Promise<EncryptedScenario> {
    const salt = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));
    const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
    const key = await deriveKey(password, salt, iterations);
    const ciphertext = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        key,
        new TextEncoder().encode(plaintext),
    );

    return {
        v: 1,
        iterations,
        salt: toBase64(salt),
        iv: toBase64(iv),
        data: toBase64(new Uint8Array(ciphertext)),
    };
}

/** The decrypted text, or `null` when the password is wrong. */
export async function decryptScenario(
    encrypted: EncryptedScenario,
    password: string,
): Promise<string | null> {
    try {
        const key = await deriveKey(
            password,
            fromBase64(encrypted.salt),
            encrypted.iterations,
        );
        const plaintext = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: fromBase64(encrypted.iv) },
            key,
            fromBase64(encrypted.data),
        );
        return new TextDecoder().decode(plaintext);
    } catch {
        // GCM authentication fails on a wrong password or a tampered payload.
        return null;
    }
}
