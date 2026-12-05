# Contributing to AttendAI

Thanks for helping. This guide covers what you need to get a change merged. For what AttendAI is and how it fits together, start with the [README](README.md). Everyone taking part is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

If you've found a security problem, don't open an issue. Follow [SECURITY.md](SECURITY.md) instead.

## Set up

You need Node.js 22 or newer, pnpm (`corepack enable`), [uv](https://docs.astral.sh/uv/) and Docker. A webcam is only needed to try face check-in by hand. The automated tests use a synthetic camera.

```sh
git clone https://github.com/hiyamr/attendai.git
cd attendai
pnpm install
pnpm bootstrap
pnpm dev
```

`pnpm bootstrap` writes `apps/web/.env` with generated development secrets, installs the Python service, downloads and verifies the face models, and prepares a seeded PostgreSQL database. `pnpm install` also installs the Git hooks described below.

## Making a change

- Branch from `main` and keep each pull request to one change. Small, reviewable pull requests get merged faster.
- Open an issue first for anything large or anything that changes how biometric data, consent, authentication or device trust works, so the approach can be agreed before you build it.
- Include tests for new behaviour and for bug fixes. A fix should come with a test that fails without it.
- For interface changes, add before and after screenshots taken with the demonstration data.
- Fill in the pull request template, including how you tested the change.

## Commits

Commits follow [Conventional Commits](https://www.conventionalcommits.org/). A `commit-msg` hook checks each message:

```text
type(scope): lowercase description without a full stop
```

Allowed types are `feat`, `fix`, `refactor`, `perf`, `style`, `test`, `build`, `ci`, `chore`, `revert` and `docs`. The scope is optional and lowercase, for example `fix(kiosk): keep the pending count after a restart`. Keep the subject under 100 characters.

A `pre-commit` hook runs Biome on staged files and fixes formatting automatically.

## Checks

Run these before opening a pull request. CI runs the same checks.

| Command            | Covers                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------------ |
| `pnpm lint`        | Biome for TypeScript, JSON and CSS, and Ruff lint and format checks for Python                         |
| `pnpm check-types` | TypeScript and mypy                                                                                    |
| `pnpm test`        | Every package's tests: shared logic, web unit and PostgreSQL integration tests, and the Python service |
| `pnpm build`       | Production build                                                                                       |
| `pnpm test:e2e`    | Playwright end-to-end tests                                                                            |

`pnpm check` applies Biome's fixes. For Python, `uv run ruff format .` and `uv run ruff check --fix .` in `services/vision` do the same.

The integration tests need Docker running. They create and migrate their own `attendai_test` database, so they never touch your development data. The end-to-end tests run against a production build, so run `pnpm build` first. Each test file creates its own seeded database and starts its own servers, so stop `pnpm dev` before running them: they need ports 3001, 3101, 3102 and 8765.

## Database changes

1. Change the Drizzle schema in [`packages/db/src/schema`](packages/db/src/schema).
2. Run `pnpm db:generate` to create a migration in `packages/db/src/migrations`, and read the generated SQL.
3. Apply it with `pnpm db:migrate`.
4. Commit the schema change and the migration together.

Never edit a migration that has already been merged. Add a new one instead. Tables that hold organisation data carry an `organization_id`, and references between them use composite foreign keys on `(organization_id, id)` so the database rejects links between organisations. Follow the same pattern for new tables.

The attendance service has its own SQLite schema managed by Alembic in `services/vision`.

## Writing and design

- Write user-facing text in British English: "organisation", "enrolment", "cancelled".
- Keep copy plain and specific. Don't claim accuracy, compliance or security properties that haven't been measured or reviewed.
- Reuse the components in `packages/ui` and the existing design tokens rather than adding new styles.

## Privacy

AttendAI deals with information about real learners, so these rules apply everywhere: code, tests, fixtures, screenshots, issues and pull requests.

- Use synthetic data only. The seed script (`pnpm db:seed`) creates fictional organisations, people and attendance history.
- Never include real names, contact details, attendance records, face images, face templates, PINs or passphrases.
- Never commit `.env` files, device credentials, signing keys or local databases.
- Don't add logging that could record biometric data, PINs or tokens.

## Licence

AttendAI is licensed under the [GNU Affero General Public License v3.0](LICENSE). By contributing, you agree that your contributions are licensed under the same terms.
