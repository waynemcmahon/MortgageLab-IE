# Mortgage Plan

A private planning tool for one house and one mortgage. It turns a scenario
file (the property, the loan as offered, cash, running costs and payoff plans)
into a strategy report: what the loan costs, how fast overpayments clear it,
what to do with a cash reserve, and how the household splits the bill.

It is not a comparison site. There are no rates tables, lender listings or
affordability calculators, and the site asks search engines not to index it.

## Privacy model

- All calculations run in the browser or locally on the command line. Nothing
  is sent to a server, put in a URL or tracked.
- A scenario loaded in the browser is kept in that browser's `localStorage`
  only.
- Real scenario files live in `scenarios/*.local.json`, and generated reports
  in `scenarios/reports/`. Both are gitignored. Never commit them, and never
  copy real figures into code, tests or docs: use `scenarios/example.json`,
  which is fictional.
- Every page is `noindex, nofollow` and `robots.txt` disallows everything.

## Running it

Requires [Bun](https://bun.sh/) and Node.js 24 or later.

```bash
bun install
bun run dev                                # http://localhost:4321
bun run scenario scenarios/example.json    # markdown report on the command line
```

The home page lets you unlock a published scenario or load a scenario file
(`scenarios/example.json` works for a trial run). See
[`scenarios/README.md`](scenarios/README.md) for the scenario format and what
the report answers.

### Publishing a scenario with the site

To have your scenario waiting when the site is deployed, set two variables in
the **host's build environment** (never in the repository):

| Variable            | Value                                |
| ------------------- | ------------------------------------ |
| `SCENARIO_JSON`     | The scenario file's contents         |
| `SCENARIO_PASSWORD` | A long random password               |

The build validates the scenario, encrypts it with the password (AES-256-GCM,
key from PBKDF2) and ships only the ciphertext; the page asks for the password
and decrypts in the browser. A static site cannot check a password, so the
ciphertext is public and the password's strength is the whole protection.
With either variable missing, nothing is published.

```bash
SCENARIO_JSON="$(cat scenarios/example.json)" SCENARIO_PASSWORD="..." bun run build
```

## Development

| Command                   | Description                               |
| ------------------------- | ----------------------------------------- |
| `bun run dev`             | Start the development server              |
| `bun run build`           | Build the static site into `dist/`        |
| `bun run preview`         | Serve the built site                      |
| `bun run lint`            | Check code with Biome                     |
| `bun run lint:fix`        | Auto-fix lint and formatting              |
| `bun run typecheck`       | `astro check`                             |
| `bun run test:unit`       | Unit tests (Vitest)                       |
| `bun run test:coverage`   | Unit tests with a coverage report         |
| `bun run test:e2e`        | Browser tests (Playwright)                |
| `bun run check`           | Lint, typecheck and unit tests            |
| `bun run scenario <file>` | Write a report for a scenario file        |

Stack: [Astro](https://astro.build/) pages with React islands,
[Tailwind CSS](https://tailwindcss.com/) v4, shadcn-style components on
[Radix UI](https://www.radix-ui.com/) in `src/components/ui/`,
[Recharts](https://recharts.org/) for charts and [Zod](https://zod.dev/) for
the scenario schema.

| Path                     | What it holds                                         |
| ------------------------ | ----------------------------------------------------- |
| `src/pages/`             | `index.astro` (the report) and `404.astro`            |
| `src/components/ui/`     | The component kit                                     |
| `src/components/scenario/` | The unlock/load island and the report view          |
| `src/lib/mortgage/`      | Amortisation, overpayment, payoff and cost modules    |
| `src/lib/scenario/`      | Report builder, markdown parser, loader, encryption   |
| `src/lib/schemas/`       | The scenario schema                                   |
| `scripts/scenario/`      | The command-line report                               |
| `scenarios/`             | The example scenario and your gitignored local ones   |

Unit tests live in `__tests__/` next to the source file, named
`<source-file>.test.ts`. E2E tests live in `tests/e2e/` and run against
`bun run preview`.

## Disclaimer

This is a personal planning aid, not financial advice. Its figures are only
as good as the scenario it is given and the simplifications in the model.
Confirm anything you act on with the lender or a qualified adviser.

## Acknowledgements and licence

Built on [MortgageLab.ie](https://github.com/barreeeiroo/MortgageLab-IE) by
Diego Barreiro Perez, an open-source Irish mortgage comparison and simulation
tool. This fork strips it down to a single-household planner.

Licensed under the MIT License; see [LICENSE](LICENSE).
