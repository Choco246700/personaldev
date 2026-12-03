# LifePilot

A personal life-management app: tasks, calendar, reminders, notes and daily planning in one place, under a sky that follows the time of day.

This repository holds the landing page and the Phase 1 web app.

## Layout

| Path | What it is |
| --- | --- |
| `apps/web` | Next.js app: landing page, signed-in app, and the `/api/v1` JSON API |
| `packages/core` | Platform-free logic shared with the future mobile app: input schemas, the natural-language capture parser, the day planner, the sky engine, recurrence and time-zone helpers |
| `packages/db` | Drizzle schema, migrations and the database client |

## Requirements

- Node 22 or later and pnpm
- PostgreSQL 15 or later

## Set up

```sh
pnpm install
createdb lifepilot
cp apps/web/.env.example apps/web/.env.local   # then fill in BETTER_AUTH_SECRET (openssl rand -base64 32)
DATABASE_URL=postgres://localhost:5432/lifepilot pnpm db:migrate
pnpm dev                                          # http://localhost:3000
```

If you change `packages/db/src/schema.ts`, run `pnpm db:generate` to write a new migration, then run `pnpm db:migrate`.

## Tests

```sh
pnpm typecheck
pnpm --filter @lifepilot/core test      # parser, planner, sky, recurrence, time zones
```

The web tests run the server services against a real database. They create and delete their own users, but use a separate database anyway:

```sh
createdb lifepilot_test
DATABASE_URL=postgres://localhost:5432/lifepilot_test pnpm db:migrate
pnpm --filter @lifepilot/web test       # set TEST_DATABASE_URL to use another database
```

## How a few things work

- **Time zones.** The app sends the browser's zone with every API request in an `x-timezone` header; a request without one is treated as UTC, and planning uses the zone saved in Settings. Day boundaries, "today", recurrence and planning are all worked out in that zone, so a 7:00 daily reminder stays at 7:00 across daylight-saving changes.
- **Capture.** `parseCapture` in `packages/core` finds dates, times, repeats, `#tags`, `!priority` and durations. When a phrase could mean two things ("Thursday", "at 7", "3/4"), it returns a question for the user instead of guessing.
- **Planning.** `planDay` is deterministic and makes no AI calls. It fits tasks around events with buffers, splits long tasks into focus blocks with breaks, keeps part of the free time open (25% by default), and gives a reason for every block. A plan changes nothing until the user accepts it.
- **The sky.** `skyAt(hour)` blends gradient stops in OKLab. The app switches to its night treatment based on how bright the sky actually is, so text contrast holds at dawn and dusk. A small inline script paints the right sky before the page hydrates.
- **Security.** Mutating API calls must come from the app's own origin. Sign-in and sign-up are rate-limited. Every query is scoped to the signed-in user. Data export and account deletion are recorded in the audit log, and the deletion record keeps no personal details.

## Not built yet

- Reminders appear inside the app and as browser notifications only. Push and email delivery need the background worker planned for Phase 2.
- There is no password reset or email verification yet, because no email provider is configured. Passkeys work.
- Phases 2–6 are still to come: the document vault with OCR (Python worker), the assistant, goals and habits, finances, family sharing, and the Expo mobile app.
