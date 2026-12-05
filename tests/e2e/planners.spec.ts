import { expect, type Page, test } from "@playwright/test";
import {
    expectOverview,
    field,
    loadExampleFile,
    loadModifiedExample,
} from "./helpers";

// The planners on the plain build, with the fictional example loaded as a file.

const PLANNERS = [
    { path: "/payoff", title: "Pay it off" },
    { path: "/refix", title: "The refix" },
    { path: "/savings", title: "Spare money" },
    { path: "/household", title: "Household" },
];

async function openWithExample(page: Page, path: string) {
    await page.goto("/");
    await loadExampleFile(page);
    await expectOverview(page);
    await page.goto(path);
}

const heading = (page: Page, name: string) =>
    page.getByRole("heading", { level: 1, name });

test.describe("The planners", () => {
    for (const { path, title } of PLANNERS) {
        test(`${title} asks for a scenario, then renders at phone width`, async ({
            page,
        }) => {
            await page.setViewportSize({ width: 390, height: 844 });
            await page.goto(path);
            await expect(heading(page, "Load your scenario")).toBeVisible();

            await loadExampleFile(page);
            await expect(heading(page, title)).toBeVisible();
            const overflow = await page.evaluate(
                () =>
                    document.documentElement.scrollWidth >
                    document.documentElement.clientWidth,
            );
            expect(overflow).toBe(false);
        });
    }

    test("a change on Pay it off moves the results, and is kept across a reload and on the Overview", async ({
        page,
    }) => {
        await openWithExample(page, "/payoff");
        const figures = page.getByRole("region", {
            name: "The plan in figures",
        });
        const before = await figures.textContent();

        await field(page, "Overpaid each month after the fix").fill("900");
        await expect(figures).not.toHaveText(before ?? "");
        await expect(page.getByText("Then overpay €900 a month")).toBeVisible();

        await page.reload();
        await expect(
            field(page, "Overpaid each month after the fix"),
        ).toHaveValue("900");
        const after = await figures.textContent();

        await page
            .getByRole("navigation", { name: "Pages" })
            .getByRole("link", { name: "Overview" })
            .click();
        await expectOverview(page);
        await expect(
            page.getByRole("region", { name: "The plan at a glance" }),
        ).toContainText("Then overpay €900 a month");

        await page
            .getByRole("region", { name: "The plan at a glance" })
            .getByRole("link", { name: "Change the plan" })
            .click();
        await expect(heading(page, "Pay it off")).toBeVisible();
        await expect(figures).toHaveText(after ?? "");

        await page
            .getByRole("button", { name: "Reset to the scenario's plan" })
            .click();
        await expect(
            field(page, "Overpaid each month after the fix"),
        ).toHaveValue("300");
    });

    test("an invalid entry is flagged and not saved", async ({ page }) => {
        await openWithExample(page, "/payoff");
        const rate = field(page, "Rate after the fix");

        await rate.fill("0");
        await expect(rate).toHaveAttribute("aria-invalid", "true");
        await rate.blur();
        await expect(rate).toHaveValue("4.15");
    });

    test("'Use this plan' applies a strategy", async ({ page }) => {
        await openWithExample(page, "/payoff");
        const strategy = page.getByRole("listitem", {
            name: "Save, then one lump sum",
        });

        await strategy.getByRole("button", { name: "Use this plan" }).click();

        await expect(strategy.getByText("Your plan")).toBeVisible();
        await expect(
            strategy.getByRole("button", { name: "In use" }),
        ).toBeDisabled();
        await expect(
            field(page, "Overpaid each month after the fix"),
        ).toHaveValue("0");
        // The comparison keeps the budget it had, so the others still spend it.
        await expect(
            page
                .getByRole("listitem", { name: "Lump sum, then overpay" })
                .getByRole("button", { name: "Use this plan" }),
        ).toBeVisible();
    });

    test("with nothing overpaid after the fix, each strategy card is a different plan", async ({
        page,
    }) => {
        await page.goto("/payoff");
        await loadModifiedExample(page, (scenario) => {
            scenario.products[0].overpaymentAllowance = {
                type: "flat",
                amount: 0,
            };
        });
        await expect(heading(page, "Pay it off")).toBeVisible();
        await field(page, "Overpaid each month after the fix").fill("0");

        const cards = page
            .getByRole("region", { name: "Ways to pay it off" })
            .getByRole("listitem");
        await expect(
            cards.filter({ hasText: "Lump sum, then overpay" }),
        ).toHaveCount(0);
        const outcomes = await cards.evaluateAll((items) =>
            items.map((item) =>
                [...item.querySelectorAll("dd")]
                    .slice(0, 2)
                    .map((dd) => dd.textContent)
                    .join(" | "),
            ),
        );
        expect(outcomes.length).toBeGreaterThan(1);
        expect(new Set(outcomes).size).toBe(outcomes.length);
        await expect(cards.filter({ hasText: "Your plan" })).toHaveCount(1);
    });

    test("the LTV target on the refix follows the lump sum and the house value", async ({
        page,
    }) => {
        await openWithExample(page, "/refix");
        const target = page.getByRole("region", { name: "The LTV target" });
        await expect(target).toContainText("Reaches 80%");

        await page.getByText("A set amount").click();
        await field(page, "Lump sum to pay in").fill("0");
        await expect(target).toContainText("Short of 80%");
        await expect(target).toContainText("To close it");

        await field(page, "House prices each year").fill("6");
        await expect(target).toContainText(
            "Below 80% at the refix without a lump sum",
        );
    });

    test("the target rate is never assumed: with none entered, no saving is claimed", async ({
        page,
    }) => {
        await openWithExample(page, "/refix");
        const worth = page.getByRole("region", {
            name: "What reaching the target is worth",
        });
        await expect(worth).toContainText("instead of");

        await field(page, "Rate if we reach the target").fill("");
        await expect(worth).toContainText(
            "on the figures entered, not the rate",
        );
    });

    test("with an allowance, the fix takes overpayments", async ({ page }) => {
        await openWithExample(page, "/payoff");
        await expect(
            field(page, "Overpaid each month during the fix"),
        ).toBeVisible();
        await expect(
            page.getByText("The fix takes no overpayments"),
        ).toHaveCount(0);
    });

    test("with a nil allowance, the during-fix overpayment is hidden and the reason given once", async ({
        page,
    }) => {
        await page.goto("/payoff");
        await loadModifiedExample(page, (scenario) => {
            scenario.products[0].overpaymentAllowance = {
                type: "flat",
                amount: 0,
            };
        });
        await expect(heading(page, "Pay it off")).toBeVisible();

        await expect(
            field(page, "Overpaid each month during the fix"),
        ).toHaveCount(0);
        await expect(
            page.getByText(
                "The fix takes no overpayments, so savings wait for the lump sum when it ends.",
            ),
        ).toHaveCount(1);
        await expect(
            page.getByRole("listitem", { name: "Overpay during the fix" }),
        ).toHaveCount(0);

        await page.goto("/savings");
        await expect(
            page.getByRole("region", {
                name: "Holding the cash during the fix",
            }),
        ).toContainText("The question is only where");
    });
});
