import { expect, test } from "@playwright/test";
import { EXAMPLE_TITLE, expectOverview, loadExampleFile } from "./helpers";

// The plain build ships no scenario: every page asks for a file.

test.describe("With no scenario published", () => {
    test.beforeEach(async ({ page }) => {
        await page.goto("/");
    });

    test("asks for a file, not a password, and shows no figures", async ({
        page,
    }) => {
        await expect(
            page.getByRole("heading", { level: 1, name: "Load your scenario" }),
        ).toBeVisible();
        await expect(page.getByLabel("Password")).toHaveCount(0);
        await expect(
            page.getByRole("button", { name: "Load scenario file" }),
        ).toBeVisible();
        await expect(page.getByRole("button", { name: "Lock" })).toHaveCount(0);
    });

    test("opens the Overview from a loaded file, and keeps it across a reload", async ({
        page,
    }) => {
        await loadExampleFile(page);
        await expectOverview(page);
        await expect(
            page.getByRole("region", { name: "The loan" }),
        ).toContainText("Example Bank");

        await page.reload();
        await expectOverview(page);
    });

    test("reports a file that is not a scenario", async ({ page }) => {
        await page.getByLabel("Scenario file").setInputFiles({
            name: "broken.json",
            mimeType: "application/json",
            buffer: Buffer.from('{ "label": "x" }'),
        });

        await expect(page.getByRole("alert")).toContainText(
            "That scenario could not be read.",
        );
        await expect(page.getByText(EXAMPLE_TITLE)).toHaveCount(0);
    });

    test("renders the full report, and rejects a broken edit", async ({
        page,
    }) => {
        await loadExampleFile(page);
        await expectOverview(page);
        await page
            .getByRole("navigation", { name: "Pages" })
            .getByRole("link", { name: "Full report" })
            .click();

        await expect(
            page.getByRole("heading", { name: /The loan as offered/ }),
        ).toBeVisible();
        expect(await page.locator("table").count()).toBeGreaterThan(5);

        await page
            .getByRole("button", { name: "Advanced: change the scenario" })
            .click();
        await page.getByLabel("Scenario JSON").fill('{ "label": "x" }');
        await page.getByRole("button", { name: "Update the report" }).click();

        await expect(page.getByRole("alert")).toContainText(
            "That scenario could not be read.",
        );
        // The stored scenario is untouched, so the report still renders.
        await expect(
            page.getByRole("heading", { name: /The loan as offered/ }),
        ).toBeVisible();
    });
});
