import { readFileSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";
import { E2E_PASSWORD, EXAMPLE_SCENARIO } from "./tests/e2e/helpers";

/**
 * Two builds are under test:
 * - `plain`: `dist/`, built with no scenario (as CI's build step makes it).
 *   Pages offer to load a scenario file.
 * - `published`: built here into `dist-e2e/` with the fictional example
 *   scenario encrypted into it, as a deployment with SCENARIO_JSON and
 *   SCENARIO_PASSWORD set would be. Tests in `*.published.spec.ts` run on it.
 */
const PLAIN_URL = "http://localhost:4321";
const PUBLISHED_URL = "http://localhost:4322";

export default defineConfig({
    testDir: "./tests/e2e",
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 0,
    workers: process.env.CI ? 1 : 4,
    reporter: "html",
    use: {
        trace: "on-first-retry",
    },
    projects: [
        {
            name: "plain",
            testIgnore: /\.published\.spec\.ts$/,
            use: { ...devices["Desktop Chrome"], baseURL: PLAIN_URL },
        },
        {
            name: "published",
            testMatch: /\.published\.spec\.ts$/,
            use: { ...devices["Desktop Chrome"], baseURL: PUBLISHED_URL },
        },
    ],
    webServer: [
        {
            command: "bun run preview",
            url: PLAIN_URL,
            reuseExistingServer: !process.env.CI,
        },
        {
            command:
                "bunx astro build --outDir dist-e2e && bunx astro preview --outDir dist-e2e --port 4322",
            url: PUBLISHED_URL,
            reuseExistingServer: !process.env.CI,
            timeout: 180_000,
            env: {
                SCENARIO_JSON: readFileSync(EXAMPLE_SCENARIO, "utf-8"),
                SCENARIO_PASSWORD: E2E_PASSWORD,
            },
        },
    ],
});
