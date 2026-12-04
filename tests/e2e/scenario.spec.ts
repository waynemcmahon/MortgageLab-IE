import { expect, test } from "@playwright/test";

test.describe("Scenario Page", () => {
    test.beforeEach(async ({ page }) => {
        await page.goto("/scenario");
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

    test("builds a report from the example scenario", async ({ page }) => {
        await page.getByRole("button", { name: "Try the example" }).click();

        await expect(
            page.getByRole("heading", { name: /The loan as offered/ }),
        ).toBeVisible();
        await expect(
            page.getByRole("navigation", { name: "Report sections" }),
        ).toBeVisible();
        expect(await page.locator("table").count()).toBeGreaterThan(5);
    });

    test("reports a broken scenario instead of rendering it", async ({
        page,
    }) => {
        await page.getByRole("button", { name: "Try the example" }).click();
        await page.getByRole("button", { name: "Edit the figures" }).click();
        await page.getByLabel("Scenario JSON").fill('{ "label": "x" }');
        await page.getByRole("button", { name: "Update the report" }).click();

        await expect(page.getByRole("alert")).toContainText(
            "That scenario could not be read.",
        );
        await expect(page.locator("table")).toHaveCount(0);
    });

    test("clears the scenario", async ({ page }) => {
        await page.getByRole("button", { name: "Try the example" }).click();
        await page.getByRole("button", { name: "Clear" }).click();

        await expect(page.locator("table")).toHaveCount(0);
        await expect(
            page.getByRole("button", { name: "Load scenario file" }),
        ).toBeVisible();
    });
});
