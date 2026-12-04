/**
 * The scenario published with the site, encrypted. **Build time only**:
 * import this from `.astro` frontmatter, never from a client component, or the
 * environment lookups below would be bundled for the browser.
 *
 * Set SCENARIO_JSON and SCENARIO_PASSWORD in the build environment (never in
 * the repository). Only the ciphertext reaches a page; without a password
 * nothing is published, so plaintext can never ship.
 *
 * The payload is computed once per build and shared by every page: the
 * module instance is shared across pages, and PBKDF2 at 600k iterations is
 * too slow to repeat per page for no gain.
 */

import { type EncryptedScenario, encryptScenario } from "./crypto";
import { loadScenario } from "./load";

let published: Promise<EncryptedScenario | null> | undefined;

async function encrypt(): Promise<EncryptedScenario | null> {
    const json = process.env.SCENARIO_JSON;
    const password = process.env.SCENARIO_PASSWORD;
    if (!json || !password) return null;

    // Build the report as well, so a scenario the pages cannot use fails the
    // build rather than the page.
    const check = loadScenario(json);
    if (!check.ok) {
        throw new Error(
            `SCENARIO_JSON is not a valid scenario: ${check.errors.join("; ")}`,
        );
    }
    return encryptScenario(json, password);
}

export function getPublishedScenario(): Promise<EncryptedScenario | null> {
    published ??= encrypt();
    return published;
}
