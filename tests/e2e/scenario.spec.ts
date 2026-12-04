import path from "node:path";
import { expect, type Page, test } from "@playwright/test";

// The fictional example scenario. Real scenarios are never used in tests.
const EXAMPLE = path.resolve(
    import.meta.dirname,
    "../../scenarios/example.json",
);

async function loadExample(page: Page) {
    await page.locator('input[type="file"]').setInputFiles(EXAMPLE);
}

test.describe("Scenario report", () => {
    test.beforeEach(async ({ page }) => {
        await page.goto("/");
    });

    test("offers to load a scenario and shows no report at first", async ({
        page,
    }) => {
        await expect(
            page.getByRole("heading", { name: "My Scenario", level: 1 }),
        ).toBeVisible();
        await expect(
            page.getByRole("button", { name: "Load scenario file" }),
        ).toBeVisible();
        await expect(page.locator("table")).toHaveCount(0);
    });

    test("does not ask for a password when no scenario is published", async ({
        page,
    }) => {
        await expect(page.locator("#scenario-password")).toHaveCount(0);
    });

    test("builds a report from a loaded scenario file", async ({ page }) => {
        await loadExample(page);

        await expect(
            page.getByRole("heading", { name: /The loan as offered/ }),
        ).toBeVisible();
        await expect(
            page.getByRole("navigation", { name: "Report sections" }),
        ).toBeVisible();
        expect(await page.locator("table").count()).toBeGreaterThan(5);
    });

    test("keeps a loaded scenario across a reload", async ({ page }) => {
        await loadExample(page);
        await expect(page.locator("table").first()).toBeVisible();

        await page.reload();

        await expect(
            page.getByRole("heading", { name: /The loan as offered/ }),
        ).toBeVisible();
    });

    test("reports a broken scenario instead of rendering it", async ({
        page,
    }) => {
        await loadExample(page);
        await page.getByRole("button", { name: "Edit the figures" }).click();
        await page.getByLabel("Scenario JSON").fill('{ "label": "x" }');
        await page.getByRole("button", { name: "Update the report" }).click();

        await expect(page.getByRole("alert")).toContainText(
            "That scenario could not be read.",
        );
        await expect(page.locator("table")).toHaveCount(0);
    });

    test("clears the scenario", async ({ page }) => {
        await loadExample(page);
        await page.getByRole("button", { name: "Clear" }).click();

        await expect(page.locator("table")).toHaveCount(0);
        await expect(
            page.getByRole("button", { name: "Load scenario file" }),
        ).toBeVisible();
    });
});
