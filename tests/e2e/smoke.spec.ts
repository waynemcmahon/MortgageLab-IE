import { expect, test } from "@playwright/test";

test.describe("Smoke Tests", () => {
    test("homepage loads and is kept out of search engines", async ({
        page,
    }) => {
        await page.goto("/");
        await expect(page).toHaveTitle(/Mortgage Plan/);
        await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
            "content",
            "noindex, nofollow",
        );
    });

    test("the report page is kept out of search engines too", async ({
        page,
    }) => {
        await page.goto("/report");
        await expect(page).toHaveTitle(/Full report/);
        await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
            "content",
            "noindex, nofollow",
        );
    });

    test("robots.txt disallows everything", async ({ request }) => {
        const response = await request.get("/robots.txt");
        expect(response.ok()).toBe(true);
        expect(await response.text()).toContain("Disallow: /");
    });

    test("the old scenario route is gone", async ({ request }) => {
        const response = await request.get("/scenario");
        expect(response.status()).toBe(404);
    });
});
