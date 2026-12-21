# OBLIQ Dashboard

[![Netlify Status](https://api.netlify.com/api/v1/badges/ad8956f2-849e-49fb-96ac-301ea70e979f/deploy-status)](https://app.netlify.com/projects/app-obliq/deploys)

Dashboard v1 for OBLIQ — built with Next.js 15, React 19, TypeScript, plain CSS, and Lucide icons. It implements the [OBLIQ dashboard design](https://www.figma.com/design/wlgXeMbhYuReooXYY1KOhS/OBLIQ_DASHBOARD_MAIN?node-id=0-1) across project, client, time-tracking, invoice, document, and accounting screens.

---

## Table of Contents

- [Tech Stack](#tech-stack)
- [Prerequisites](#prerequisites)
- [Getting Started](#getting-started)
  - [Quick Start (Browser Storage)](#quick-start-browser-storage)
  - [Full-Stack Setup (PostgreSQL + API)](#full-stack-setup-postgresql--api)
  - [Staging & Deployed Environments](#staging--deployed-environments)
  - [Production Build](#production-build)
- [Environment Variables](#environment-variables)
- [Available Scripts](#available-scripts)
- [API Reference](#api-reference)
- [Database & Migrations](#database--migrations)
- [Architecture & Data Flow](#architecture--data-flow)
- [Testing & Quality Checks](#testing--quality-checks)
- [Contributing](#contributing)

---

## Tech Stack

| Layer      | Technology                                                              |
| ---------- | ----------------------------------------------------------------------- |
| Framework  | Next.js 15 (App Router), React 19, TypeScript 5                         |
| Styling    | Plain CSS, Lucide Icons                                                 |
| Backend    | Next.js Route Handlers (`src/app/api`), Server Modules (`src/server`)   |
| Database   | PostgreSQL 15+, [Drizzle ORM](https://orm.drizzle.team/), `postgres.js` |
| Auth       | Auth0 (`@auth0/nextjs-auth0`) + dev identity fallback                   |
| Validation | Zod                                                                     |
| Tooling    | ESLint, Prettier, Husky, `lint-staged`, Node Test Runner                |

---

## Prerequisites

- **Node.js** `>= 22.18.0`
- **npm** (bundled with Node.js)
- **Docker** (optional, for local PostgreSQL via `docker compose`) or any **PostgreSQL 15+** instance

---

## Getting Started

### Quick Start (Browser Storage)

In local development without `NEXT_PUBLIC_WORKSPACE_SOURCE=api`, the app uses browser storage and design fixtures so it can run without a database:

```sh
npm ci
npm run dev -- -p 4173
```

Open [http://127.0.0.1:4173/](http://127.0.0.1:4173/).

### Full-Stack Setup (PostgreSQL + API)

To run against PostgreSQL with Next.js API route handlers:

```sh
cp .env.example .env
docker compose up -d      # Starts Postgres on 127.0.0.1:5433
npm run db:migrate        # Applies drizzle/*.sql
npm run db:seed           # Seeds a demo firm for DEV_AUTH_ID from design fixtures
```

Set `NEXT_PUBLIC_WORKSPACE_SOURCE=api` in `.env` and restart `npm run dev -- -p 4173` to load all screens from the database.

### Staging & Deployed Environments

- **Environment Parity**: Set `APP_ENV` and `NEXT_PUBLIC_APP_ENV` to the same value (`staging` or `production`) and set `NEXT_PUBLIC_WORKSPACE_SOURCE=api`. Production always uses the API path and never falls back to browser fixtures; the app refuses browser fixture mode in staging/production and rejects unknown environment/source values.
- **Staging Synthetic Seeding**: Production must never use the synthetic seed. For a staging database only, use a dedicated, empty database whose name ends in `_staging` and a staging-only `DEV_AUTH_ID`. Set:
  ```sh
  APP_ENV=staging
  NEXT_PUBLIC_APP_ENV=staging
  NEXT_PUBLIC_WORKSPACE_SOURCE=api
  SEED_SYNTHETIC_DATA=true
  ```
  Then run `npm run db:migrate` and `npm run db:seed`. The seed writes a `SYNTHETIC DEMO` firm name and marks the firm so the dashboard displays a persistent synthetic-data warning. It rejects production configuration and staging database names without the `_staging` suffix — never point this seed at a production database. Staging API access still follows the repository's configured authentication/session setup.

### Production Build

Stop the development server before building, then run:

```sh
npm run build
npm start -- -p 4173
```

---

## Environment Variables

Copy `.env.example` to `.env` and adjust as needed:

| Variable                       | Default                                       | Description                                                                                       |
| ------------------------------ | --------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_WORKSPACE_SOURCE` | `api`                                         | `"api"` uses the Postgres-backed API; `"local"` keeps data in browser storage (dev only).         |
| `APP_ENV`                      | `development`                                 | Server environment (`development`, `staging`, or `production`). Must match `NEXT_PUBLIC_APP_ENV`. |
| `NEXT_PUBLIC_APP_ENV`          | `development`                                 | Client environment (`development`, `staging`, or `production`). Must match `APP_ENV`.             |
| `SEED_SYNTHETIC_DATA`          | `false`                                       | Required (`true`) only when running the synthetic seed with `APP_ENV=staging`.                    |
| `DATABASE_URL`                 | `postgres://obliq:obliq@127.0.0.1:5433/obliq` | Postgres connection string. Use pooled URLs for hosted providers (Neon/Supabase).                 |
| `DB_POOL_MAX`                  | `5`                                           | Maximum connections per server instance in the database pool.                                     |
| `DEV_AUTH_ID`                  | `dev\|naman`                                  | Development-only seeded user identity; ignored when `NODE_ENV=production`.                        |
| `AUTH_ENABLED`                 | `false`                                       | Set to `"true"` to require Auth0 login.                                                           |
| `AUTH0_DOMAIN`                 | `your-tenant.us.auth0.com`                    | Auth0 tenant domain.                                                                              |
| `AUTH0_CLIENT_ID`              | —                                             | Auth0 application client ID.                                                                      |
| `AUTH0_CLIENT_SECRET`          | —                                             | Auth0 application client secret.                                                                  |
| `AUTH0_SECRET`                 | —                                             | Session encryption secret (`openssl rand -hex 32`).                                               |
| `APP_BASE_URL`                 | `http://localhost:4173`                       | Base URL for Auth0 callbacks.                                                                     |
| `GEMINI_API_KEY`               | —                                             | Optional locally; used by the GitHub Actions AI PR Review Agent.                                  |

---

## Available Scripts

| Command                | Purpose                                                             |
| ---------------------- | ------------------------------------------------------------------- |
| `npm run dev`          | Start Next.js development server on `127.0.0.1`                     |
| `npm run build`        | Build the production bundle                                         |
| `npm run start`        | Start the production server on `127.0.0.1`                          |
| `npm run check`        | Run Prettier check, ESLint, TypeScript, tests, and production build |
| `npm run format`       | Format all files with Prettier                                      |
| `npm run format:check` | Verify formatting without modifying files                           |
| `npm run lint`         | Run ESLint with `--max-warnings 0`                                  |
| `npm run typecheck`    | Run `tsc --noEmit`                                                  |
| `npm test`             | Run client and server unit test suites                              |
| `npm run test:client`  | Run browser-side state tests (`tests/client/`)                      |
| `npm run test:server`  | Run data, validation, and API tests (`tests/server/`)               |
| `npm run test:db`      | Run Postgres integration tests (`tests/integration/`)               |
| `npm run db:generate`  | Generate Drizzle SQL migrations from `src/server/db/schema.ts`      |
| `npm run db:migrate`   | Apply `drizzle/*.sql` migrations                                    |
| `npm run db:seed`      | Seed demo firm data for `DEV_AUTH_ID`                               |
| `npm run db:studio`    | Open Drizzle Studio database browser                                |

---

## API Reference

| Route                    | Method | Purpose                                           |
| ------------------------ | ------ | ------------------------------------------------- |
| `/api/health`            | `GET`  | Server and database health status                 |
| `/api/workspace`         | `GET`  | Load the firm's clients, projects, invoices, etc. |
| `/api/workspace/records` | `POST` | Create a client, project, invoice, or document    |
| `/api/workspace/time`    | `POST` | Save a timer session                              |

> **Authentication note:** Login is disabled by default (`AUTH_ENABLED=false`). In development, requests act as the seeded user specified by `DEV_AUTH_ID`. In production, workspace routes return `401` unless Auth0 is configured and enabled.

---

## Database & Migrations

1. Update the schema in `src/server/db/schema.ts`.
2. Generate the migration SQL and snapshot:
   ```sh
   npm run db:generate
   ```
3. Commit the generated files in `drizzle/`.
4. Apply migrations locally with `npm run db:migrate` or inspect tables with `npm run db:studio`.

---

## Architecture & Data Flow

- **Development Fixtures vs. API Data**: Development preview mode uses synthetic design fixtures from `src/data/dashboard.ts` (never production customer records). Staging and production use the API and firm-scoped database records. In API mode, project metrics, invoices, team members, and activity come from that firm's records; a new firm with no records shows empty lists and zero totals.
- **Tracked Hours & Timer Persistence**: The dashboard chart measures tracked time-entry hours, not revenue; its values are calculated from the firm's saved time entries, and its CSV export uses the same unit. The timer persists its active project and start time across refreshes and closed tabs when browser storage is available. Creating a new project does not change the active selection, and a first session requires an explicit project selection.
- **Workspace Adapter (`WorkspaceSource`)**: Defines async `load`, `create`, and `saveTime` methods. `src/lib/workspace-source.ts` exports either the browser-storage or API implementation, consumed by screens via `useWorkspace`.
- **Resilience**: Forms await successful saves, prevent duplicate submissions while saving, and preserve input if a request fails. Failed loads expose a **Retry** action; failed time saves retain the recorded duration for retry. Email delivery is not implemented.

For the full file map, adapter contract, and backend layout, see [docs/lld.md](docs/lld.md).

---

## Testing & Quality Checks

Run the full verification suite before opening a pull request:

```sh
npm run check
```

This runs Prettier, ESLint (`--max-warnings 0`), TypeScript (`tsc --noEmit`), unit tests, and `next build`. Husky automatically runs formatting on staged files, linting, type checking, and tests on commit.

Server tests include **workspace isolation checks** that require PostgreSQL; they skip with a notice when `DATABASE_URL` is unset locally and run against Postgres in CI.

---

## Contributing

Please read [CONTRIBUTING.md](CONTRIBUTING.md) for branch naming, Conventional Commits, pull request templates, and label conventions. See also [SECURITY.md](SECURITY.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

Licensed under the terms in [LICENSE](LICENSE).
