import { expect, test } from "@playwright/test";
import {
    EXAMPLE_TITLE,
    expectOverview,
    loadExampleFile,
    unlock,
} from "./helpers";

// This build ships the fictional example scenario, encrypted with a test
// password (see playwright.config.ts).

test.describe("With a scenario published", () => {
    test.beforeEach(async ({ page }) => {
        await page.goto("/");
    });

    test("asks for the password and shows no figures until then", async ({
        page,
    }) => {
        await expect(
            page.getByRole("heading", { level: 1, name: "Unlock your plan" }),
        ).toBeVisible();
        await expect(page.getByText(EXAMPLE_TITLE)).toHaveCount(0);
        await expect(
            page.getByRole("button", { name: "Load a scenario file instead" }),
        ).toBeVisible();
    });

    test("rejects a wrong password", async ({ page }) => {
        await unlock(page, "not-the-password");

        await expect(page.getByRole("alert")).toContainText(
            "That password did not open it.",
        );
        await expect(page.getByText(EXAMPLE_TITLE)).toHaveCount(0);
    });

    test("unlocks to the Overview: the loan and the plan", async ({ page }) => {
        await unlock(page);
        await expectOverview(page);

        const loan = page.getByRole("region", { name: "The loan" });
        await expect(loan).toContainText("Example Bank");
        await expect(loan).toContainText("€270,000");
        await expect(loan).toContainText("3.60% fixed");

        const plan = page.getByRole("region", {
            name: "The plan at a glance",
        });
        await expect(plan).toContainText("Lump sum at the refix");
        await expect(plan).toContainText("Interest saved");
        await expect(plan).toContainText(/Reaches 80%/);
        await expect(plan.getByText("Balance owed")).toBeVisible();
        await expect(plan.locator(".recharts-line")).toHaveCount(2);

        await expect(
            page.getByRole("region", { name: "Monthly cost of the house" }),
        ).toContainText("estimate");
        await expect(
            page.getByRole("region", { name: "Still to confirm" }),
        ).toContainText("overpayment allowance");
    });

    test("stays unlocked across pages, and lock clears it", async ({
        page,
    }) => {
        await unlock(page);
        await expectOverview(page);

        await page
            .getByRole("navigation", { name: "Pages" })
            .getByRole("link", { name: "Full report" })
            .click();
        await expect(page).toHaveURL(/\/report\/?$/);
        await expect(
            page.getByRole("heading", { name: /The loan as offered/ }),
        ).toBeVisible();

        await page
            .getByRole("navigation", { name: "Pages" })
            .getByRole("link", { name: "Overview" })
            .click();
        await expectOverview(page);

        await page.getByRole("button", { name: "Lock" }).click();
        await expect(
            page.getByRole("heading", { level: 1, name: "Unlock your plan" }),
        ).toBeVisible();
        await expect(page.getByText(EXAMPLE_TITLE)).toHaveCount(0);

        await page.goto("/report");
        await expect(
            page.getByRole("heading", { level: 1, name: "Unlock your plan" }),
        ).toBeVisible();
        expect(
            await page.evaluate(() => Object.keys(localStorage).sort()),
        ).not.toContain("personal-scenario");
    });

    test("opens from a file instead of the password", async ({ page }) => {
        await loadExampleFile(page);
        await expectOverview(page);
    });

    test("navigates from the menu on a phone", async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await unlock(page);
        await expectOverview(page);

        await page.getByRole("button", { name: "Open menu" }).click();
        await page
            .getByRole("dialog")
            .getByRole("link", { name: "Full report" })
            .click();
        await expect(
            page.getByRole("heading", { name: /The loan as offered/ }),
        ).toBeVisible();

        const overflow = await page.evaluate(
            () =>
                document.documentElement.scrollWidth >
                document.documentElement.clientWidth,
        );
        expect(overflow).toBe(false);
    });
});

test.describe("The planners, published", () => {
    for (const [path, title] of [
        ["/payoff", "Pay it off"],
        ["/refix", "The refix"],
        ["/savings", "Spare money"],
        ["/household", "Household"],
    ]) {
        test(`${title} stays locked until unlocked`, async ({ page }) => {
            await page.goto(path);
            await expect(
                page.getByRole("heading", {
                    level: 1,
                    name: "Unlock your plan",
                }),
            ).toBeVisible();
            await expect(page.getByText("Example Bank")).toHaveCount(0);

            await unlock(page);
            await expect(
                page.getByRole("heading", { level: 1, name: title }),
            ).toBeVisible();
        });
    }
});
