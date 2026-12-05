import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, type Page } from "@playwright/test";

/** The fictional example scenario. Real scenarios are never used in tests. */
export const EXAMPLE_SCENARIO = path.resolve(
    import.meta.dirname,
    "../../scenarios/example.json",
);

/** The password the `published` build encrypts the example with. */
export const E2E_PASSWORD = "test-password-123";

/** The example's property label, which the Overview uses as its title. */
export const EXAMPLE_TITLE = "12 Example Terrace, Sampletown";

export async function loadExampleFile(page: Page) {
    await page.getByLabel("Scenario file").setInputFiles(EXAMPLE_SCENARIO);
}

export async function unlock(page: Page, password = E2E_PASSWORD) {
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Unlock" }).click();
}

export async function expectOverview(page: Page) {
    await expect(
        page.getByRole("heading", { level: 1, name: EXAMPLE_TITLE }),
    ).toBeVisible();
}

/** The example scenario with a change, loaded as a file. */
export async function loadModifiedExample(
    page: Page,
    change: (scenario: { products: Array<Record<string, unknown>> }) => void,
) {
    const scenario = JSON.parse(readFileSync(EXAMPLE_SCENARIO, "utf-8"));
    change(scenario);
    await page.getByLabel("Scenario file").setInputFiles({
        name: "example-modified.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(scenario)),
    });
}

/** A field on a planner: its text box, not the slider that shares its label. */
export function field(page: Page, name: string) {
    return page.getByRole("textbox", { name, exact: true });
}
