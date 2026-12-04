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
- The plan (facts, simulation, strategies, wording) → lib/plan/

## Quick Reference

- **Package manager**: Bun (not npm)
- **Linter/formatter**: Biome - run `bun run lint:fix` before commits
- **Path alias**: `@/*` → `./src/*`
- **Testing**: Vitest for unit tests (`bun run test:unit`), Playwright for E2E (`bun run test:e2e`)
- **All checks**: `bun run check` (lint + typecheck + unit tests)

## Architecture

**Island pattern**: Astro pages (.astro) with React islands that hydrate client-side.

**Pages**: `/` (Overview, `components/overview/`), the planners `/payoff`, `/refix`, `/savings`, `/household` (`components/<page>/`), and `/report` (Full report, `components/scenario/ReportIsland.tsx`). The header nav is `NAV_ITEMS` in `lib/constants/nav.ts`; add a page there and it appears on desktop and in the mobile sheet. `404.astro` is the only other page.

**One scenario, every page**: each page's island wraps its content in `ScenarioGate` (`components/scenario/ScenarioGate.tsx`), which shows the unlock card until a scenario is in `localStorage` and then provides it through `useScenario()` (`{ text, scenario, facts }`). Pages share state only through `localStorage`; `useStoredValue()` (`hooks/use-stored-value.ts`) follows a key across islands and tabs, because `lib/storage/*` raise a same-page event on every write (the browser's `storage` event only reaches other tabs). The gate renders nothing until hydration, as the server has no storage. Plan settings go through `usePlanSettings()` (`hooks/use-plan-settings.ts`); planner pages use `usePlan()` (`hooks/use-plan.ts`), which adds a fixed `today` and the simulated plan. `update()` drops a change that would not validate, because stored settings that fail validation load as the defaults. The header's Lock clears the scenario and the plan settings; storing a *different* scenario also drops the plan settings.

**Not indexed**: every page is `noindex, nofollow` (set in `Layout.astro`), `public/robots.txt` disallows all, and there is no `site`, sitemap, canonical or Open Graph metadata. Keep it that way; do not reintroduce the upstream domain.

**Published scenario**: `lib/scenario/published.ts` reads `SCENARIO_JSON` and `SCENARIO_PASSWORD` from the build environment, validates the scenario, and encrypts it once per build (the module instance is shared by every page, so all pages carry the same ciphertext). Pages call `getPublishedScenario()` in their frontmatter and pass the result to their island. Import it only from `.astro` frontmatter, never from a client component. Only ciphertext reaches a page; with either variable missing nothing is published. After a build with a scenario set, the plaintext must not appear anywhere in `dist/`.

**Bundles**: `astro.config.mjs` puts the report builder (`lib/scenario/report|load|markdown.ts`) in its own `report` chunk so the Overview does not download it. Parse a scenario with `lib/scenario/parse.ts`, not `load.ts`, unless the page shows the report.

**E2E builds**: Playwright runs two projects (`playwright.config.ts`): `plain` against `dist/` (build it first with no scenario set) and `published` (`*.published.spec.ts`) against `dist-e2e/`, which the config builds itself with `scenarios/example.json` encrypted under a test password.

**Planner UI gotchas**: `NumberField` keeps what is typed while focused and passes on only values inside `min`/`max`, so a half-typed rate never reaches storage; label it uniquely, as the slider thumb shares the label (in Playwright, find the text box with `getByRole("textbox", { name })`). Wrap a wide table in `relative overflow-x-auto`: without `relative`, an absolutely positioned `sr-only` child escapes the scroll box and widens the page at phone width. Grid children that hold tables need `min-w-0` (`Section` has it). The header shows every page from `md` up, with the Lock label visually hidden below `lg` to fit six items.

**UI kit**: `src/components/ui/` is a shadcn-style kit (`components.json`). Most of it is unused for now and kept for later features; do not delete parts of it because nothing imports them.

**Personal data**: `scenarios/*.local.json` and `scenarios/reports/` are gitignored and hold real salary, savings and address data. Never move that content into a tracked file, a test fixture, a commit message or a PR body. `scenarios/example.json` is the only tracked scenario and its data is fictional. Tracked files must not carry personal details (names, address, application numbers, real amounts).

## Key Directories

- src/lib/ - Business logic (see @src/lib/CLAUDE.md)
- src/components/scenario/ - `ScenarioGate` and `UnlockCard` (shared by every page), `ReportIsland` and `ReportView` (renders the report markdown as React)
- src/components/overview/ - the Overview page
- src/components/plan/ - shared by the Overview and the planners: `Section`/`Stat`/`FactList`/`Callout`/`Badge`/`PageHeader` (`parts.tsx`), `BalanceChart`, `HouseCostTable`, `MortgagePage` (handles a scenario with no product), `LumpSumField`, and `NumberField`/`ChoiceField` (`fields.tsx`)
- src/components/{payoff,refix,savings,household}/ - the planners; each `*Island.tsx` wraps its page in `ScenarioGate`
- scenarios/ - Purchase scenarios (see @scenarios/README.md). **Never commit `*.local.json` or `reports/` - they hold real financial data.**
- scripts/scenario/analyse.ts - `bun run scenario <file>`, the command-line report
