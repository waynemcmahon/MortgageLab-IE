// @ts-check

import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @returns {import('vite').Plugin} */
function serveDataFolder() {
    return {
        name: "serve-data-folder",
        configureServer(server) {
            // Serve /data from the data folder during development
            server.middlewares.use("/data", (req, res, next) => {
                const filePath = path.join(__dirname, "data", req.url || "");
                if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
                    res.setHeader("Content-Type", "application/json");
                    fs.createReadStream(filePath).pipe(res);
                } else {
                    next();
                }
            });
        },
    };
}

/** Short commit hash, from the host's build environment or from git. */
function buildCommit() {
    const fromHost = process.env.VERCEL_GIT_COMMIT_SHA;
    if (fromHost) return fromHost.slice(0, 7);
    try {
        return execSync("git rev-parse --short HEAD").toString().trim();
    } catch {
        return "unknown";
    }
}

// https://astro.build/config
export default defineConfig({
    site: "https://www.mortgagelab.ie",
    base: "/",

    integrations: [react(), sitemap()],

    vite: {
        define: {
            __BUILD_TIME__: Date.now(),
            __BUILD_COMMIT__: JSON.stringify(buildCommit()),
        },
        plugins: [tailwindcss(), serveDataFolder()],
        build: {
            rollupOptions: {
                output: {
                    // Consolidate small chunks into logical groups
                    manualChunks: (id) => {
                        // Node modules - group by package
                        if (id.includes("/node_modules/")) {
                            // Lucide icons - bundle all icons together
                            if (id.includes("lucide-react")) {
                                return "icons";
                            }

                            // Radix UI primitives
                            if (id.includes("@radix-ui")) {
                                return "radix";
                            }
                        }

                        // Scenario report - only the /scenario page needs it
                        if (id.includes("/lib/scenario/")) {
                            return "scenario";
                        }

                        // Core library
                        if (id.includes("/lib/")) {
                            return "lib";
                        }
                    },
                },
            },
        },
    },
});
