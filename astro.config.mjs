// @ts-check

import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

// https://astro.build/config
// No `site`: this is a private tool with no canonical public URL.
export default defineConfig({
    base: "/",

    integrations: [react()],

    vite: {
        define: {
            __BUILD_TIME__: Date.now(),
        },
        plugins: [tailwindcss()],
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

                        // Scenario report code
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
