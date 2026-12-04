# Mortgage Plan

Private planning tool for one household's house and mortgage, forked from the
open-source MortgageLab.ie. See @README.md for setup and the privacy model.

## Conventions

### Document What You Learn

When discovering patterns, gotchas, or non-obvious behavior, update the relevant CLAUDE.md file. Keep entries concise - no redundant or self-explanatory info.

### Keep Components Light

React components (src/components/) should be thin presentation layers. Extract pure JS logic to src/lib/:

- Calculations → lib/mortgage/ or lib/utils/
- Data transforms → lib/utils/
- Report building → lib/scenario/

## Quick Reference

- **Package manager**: Bun (not npm)
- **Linter/formatter**: Biome - run `bun run lint:fix` before commits
- **Path alias**: `@/*` → `./src/*`
- **Testing**: Vitest for unit tests (`bun run test:unit`), Playwright for E2E (`bun run test:e2e`)
- **All checks**: `bun run check` (lint + typecheck + unit tests)

## Architecture

**Island pattern**: Astro pages (.astro) with React islands that hydrate client-side.

**Single route**: `/` (`src/pages/index.astro`) renders `ScenarioIsland`, which unlocks a published scenario, loads a scenario file or the example, and renders the report. `404.astro` is the only other page.

**Not indexed**: every page is `noindex, nofollow` (set in `Layout.astro`), `public/robots.txt` disallows all, and there is no `site`, sitemap, canonical or Open Graph metadata. Keep it that way; do not reintroduce the upstream domain.

**Published scenario**: `index.astro` reads `SCENARIO_JSON` and `SCENARIO_PASSWORD` from the build environment, validates the scenario, and encrypts it at build time (`lib/scenario/crypto.ts`). Only ciphertext reaches the page; with either variable missing nothing is published. After a build with a scenario set, the plaintext must not appear anywhere in `dist/`.

**UI kit**: `src/components/ui/` is a shadcn-style kit (`components.json`). Most of it is unused for now and kept for later features; do not delete parts of it because nothing imports them.

**Personal data**: `scenarios/*.local.json` and `scenarios/reports/` are gitignored and hold real salary, savings and address data. Never move that content into a tracked file, a test fixture, a commit message or a PR body. `scenarios/example.json` is the only tracked scenario and its data is fictional. Tracked files must not carry personal details (names, address, application numbers, real amounts).

## Key Directories

- src/lib/ - Business logic (see @src/lib/CLAUDE.md)
- src/components/scenario/ - `ScenarioIsland` (unlock/load) and `ReportView` (renders the report markdown as React)
- scenarios/ - Purchase scenarios (see @scenarios/README.md). **Never commit `*.local.json` or `reports/` - they hold real financial data.**
- scripts/scenario/analyse.ts - `bun run scenario <file>`, the command-line report
