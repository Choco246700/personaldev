# LifePilot

A personal life-management app: tasks, calendar, reminders, notes, documents and daily planning in one place, under a sky that follows the time of day.

This repository holds the landing page, the Phase 1 web app, and Phase 2's document vault.

## Layout

| Path | What it is |
| --- | --- |
| `apps/web` | Next.js app: landing page, signed-in app, and the `/api/v1` JSON API |
| `packages/core` | Platform-free logic shared with the future mobile app: input schemas, the natural-language capture parser, the day planner, the sky engine, recurrence and time-zone helpers |
| `packages/db` | Drizzle schema, migrations and the database client |
| `workers/background` | Python background worker: reads uploaded documents (text, OCR, dates, previews), sends email over SMTP, and fires reminders while the app is closed |

## Requirements

- Node 22 or later and pnpm
- PostgreSQL 15 or later
- For documents: [uv](https://docs.astral.sh/uv/) (it installs the worker's Python) and Tesseract (`brew install tesseract`, or `apt install tesseract-ocr`). English comes with Tesseract; for other document languages install their packs (`brew install tesseract-lang` or `apt install tesseract-ocr-fra`…, or copy single `.traineddata` files from [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) into Tesseract's `tessdata` folder). The worker reports what's installed, and Settings only offers those

## Set up

```sh
pnpm install
createdb lifepilot
cp apps/web/.env.example apps/web/.env.local   # then fill in BETTER_AUTH_SECRET and DOCUMENTS_KEY
                                                  # (each: openssl rand -base64 32) and STORAGE_DIR
DATABASE_URL=postgres://localhost:5432/lifepilot pnpm db:migrate
pnpm dev                                          # http://localhost:3000, plus the worker (documents, email, reminders)
pnpm mailbox                                      # optional second terminal: catches outgoing email locally instead of sending it
```

`pnpm dev` runs the web app and the Python worker together, each line labelled `web` or `worker`. Use `pnpm dev:web` and `pnpm worker` to run them separately. Without the worker, uploads stay at "Reading…", emails stay queued, and reminders only appear while the app is open. It catches up on everything when it starts.

### Email

Email goes out over SMTP, so there's no email service to sign up for. The web app sends each email itself right after queuing it, and the Python worker sends queued email too where it runs; both claim emails from the same outbox, so each goes out once. Anything that fails is retried by the worker or the next tick (after 1 min, 5 min, 30 min, 2 h and 6 h). In development, `pnpm mailbox` runs a local SMTP server that keeps every email in `.data/mail` (as `.eml` and `.html`) and prints the links in it; nothing reaches a real inbox.

To send real email for free, use an existing email account. With Gmail: turn on 2-step verification, create an app password at https://myaccount.google.com/apppasswords, then set:

```sh
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURITY=starttls
SMTP_USER=you@gmail.com
SMTP_PASSWORD="the 16-character app password"
SMTP_FROM="LifePilot <you@gmail.com>"
```

Email to addresses on domains reserved for testing (`example.test`, `example.com` and the like) isn't sent through a real mail server, since it would only bounce back to your inbox; `pnpm mailbox` still catches it. Gmail allows about 500 emails a day from a personal account, and `SMTP_FROM` must be that account's address. Moving to a paid provider later is only a change of these variables.

What's sent: household invitations, a confirmation email on sign-up with a link and a 6-digit code (an account can't be signed in to until its email is confirmed; the link, or the code typed on the "Check your email" screen, signs it in; a code lasts an hour and allows five tries, at most five codes go out per account a day, and the code is cancelled once the link is used; Better Auth's other email-code routes, such as signing in by code, are switched off), a note to the owner when someone tries to sign up with an address that already has an account (the form answers the same either way, so it can't be used to find out who has one), password reset links (valid for an hour, usable once; a reset signs out every device), and reminders that come due while LifePilot isn't open. Reminder emails only go to confirmed addresses, respect quiet hours, and can be turned off in Settings. An open tab gets two minutes to show a reminder before it's emailed, so nobody gets both.

### File storage

Documents are stored on the server's disk (`STORAGE_DIR`) by default. To share them between several servers, or keep them off the server, use any S3-compatible bucket: Cloudflare R2 and Backblaze B2 both have free tiers of about 10 GB. Fill in the `S3_` settings in `apps/web/.env.local` (see `.env.example`), copy any existing files across with `pnpm storage:copy` (it can be run again safely and leaves the originals alone), then set `STORAGE_DRIVER=s3` and restart. Files are encrypted before they're uploaded, so the provider only ever holds ciphertext.

`DOCUMENTS_KEY` encrypts every stored file. Back it up somewhere safe: if it's lost, the stored files can't be opened.

If you change `packages/db/src/schema.ts`, run `pnpm db:generate` to write a new migration, then run `pnpm db:migrate`.

## Hosting on Vercel

The web app runs on Vercel; the rest lives with free services:

- **Database:** Neon Postgres, added to the Vercel project from its Storage tab. It sets `DATABASE_URL` (pooled, used by the app) and `DATABASE_URL_UNPOOLED` (direct, used for migrations and the worker).
- **Documents:** a Backblaze B2 bucket through the `S3_` settings, with `STORAGE_DRIVER=s3`. Vercel's disk doesn't keep files.
- **Email:** sent by the app itself (see Email above), with the same `SMTP_` settings as locally.
- **Reminders while the app is closed:** `.github/workflows/tick.yml` calls `/api/internal/tick` every 5 minutes (free in a public repository; a private one's free minutes don't cover it). Set the repository secrets `LIFEPILOT_URL` (the app's address) and `WORKER_SECRET` (the same value as on Vercel). Vercel's own scheduled jobs only run once a day on the free plan.
- **Reading documents (OCR)** happens in the same GitHub Actions workflow: when the tick reports documents waiting, a second job installs Tesseract and runs `lifepilot-read-documents`, which reads what's waiting and stops. It needs the repository secret `WORKER_ENV`, holding one `NAME=value` per line: `DATABASE_URL` (the direct, unpooled address), `DOCUMENTS_KEY`, `STORAGE_DRIVER` and the `S3_` settings. For OCR languages besides English, set the repository variable `OCR_LANGUAGES` (Tesseract codes such as `fra deu`). Run in a public repository, these minutes are free. `pnpm worker:hosted` still runs the full worker on any computer, against the hosted database and bucket.
- **Search engines** find the landing page, sign-up and sign-in through `/sitemap.xml` and `/robots.txt`, built from `NEXT_PUBLIC_APP_URL`; pages behind sign-in say `noindex`. To verify the site in Google Search Console, choose the "HTML tag" method, set its code as `GOOGLE_SITE_VERIFICATION` on Vercel, redeploy, then submit `sitemap.xml` there.
- **Notifications on phones and computers** need a pair of push keys, made once with `pnpm --filter @lifepilot/web exec web-push generate-vapid-keys`: set them as `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` on Vercel (and in `.env.local` to try it locally). Without them, Settings offers the older notifications that only work while LifePilot is open. Changing the keys turns notifications off on every device until each turns them on again.
- **Uploads** are limited to 4 MB there (`NEXT_PUBLIC_MAX_DOCUMENT_MB=4`), because Vercel refuses larger request bodies.

Set on Vercel: `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` and `NEXT_PUBLIC_APP_URL` (the app's address), `DOCUMENTS_KEY`, `WORKER_SECRET`, `DATABASE_POOL_MAX=5`, the `SMTP_` and `S3_` settings, `STORAGE_DRIVER=s3`, `NEXT_PUBLIC_MAX_DOCUMENT_MB=4`, and `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`. To create or update the hosted database's tables, run `pnpm db:migrate:hosted` (it reads `apps/web/.env.hosted.local`).

## Tests

```sh
pnpm typecheck
pnpm lint                               # Tailwind classes in their standard form, and ruff on the worker
pnpm lint:fix                           # rewrites what it can
pnpm --filter @lifepilot/core test      # parser, planner, sky, recurrence, time zones
```

The web tests run the server services against a real database. They create and delete their own users, but use a separate database anyway:

```sh
createdb lifepilot_test
DATABASE_URL=postgres://localhost:5432/lifepilot_test pnpm db:migrate
pnpm --filter @lifepilot/web test       # set TEST_DATABASE_URL to use another database
pnpm test:worker                        # documents, OCR, encryption, S3 storage and email delivery (needs Tesseract and the test database)
```

## How a few things work

- **Time zones.** The app sends the browser's zone with every API request in an `x-timezone` header; a request without one is treated as UTC, and planning uses the zone saved in Settings. Day boundaries, "today", recurrence and planning are all worked out in that zone, so a 7:00 daily reminder stays at 7:00 across daylight-saving changes.
- **Capture.** `parseCapture` in `packages/core` finds dates, times, repeats, `#tags`, `!priority` and durations. When a phrase could mean two things ("Thursday", "at 7", "3/4"), it returns a question for the user instead of guessing.
- **Planning.** `planDay` is deterministic and makes no AI calls. It fits tasks around events with buffers, splits long tasks into focus blocks with breaks, keeps part of the free time open (25% by default), and gives a reason for every block. A plan changes nothing until the user accepts it.
- **The sky.** `skyAt(hour, { sunrise, sunset })` blends gradient stops in OKLab. The stops are drawn for a standard day; `warpHour` maps the real day onto it so dawn and dusk land at the real times (twilight keeps its length, midday and midnight stretch). Sunrise and sunset come from `sunTimes` in `packages/core/src/sun.ts` (standard solar formulas, about a minute's accuracy) for the location saved in Settings, rounded to about a kilometre, or estimated from the time zone's city. Polar day and night are handled. The app switches to its night treatment based on how bright the sky actually is, so text contrast holds at dawn and dusk. A small inline script paints the right sky before the page hydrates, using the same warp function.
- **Documents.** An upload is checked by its first bytes (PDF, JPEG, PNG, WebP or plain text only), encrypted with AES-256-GCM and written under `STORAGE_DIR`; the database row is queued and Postgres `NOTIFY` wakes the worker. The worker decrypts it, takes embedded text from PDFs or runs Tesseract on scans and photos, and looks for dates by the words written before them ("Date of expiry", "payable by", "runs from … to …"). Dates of birth are skipped. What it finds is shown as suggestions: reminders and the expiry date are only set when the user picks them. Several workers can run at once; each claims a job with `SKIP LOCKED`, and a job is tried three times before it is marked as failed.
- **Document languages.** Each account picks up to three languages its documents are in (Settings → Documents); a single document can be read again in others from its panel. The worker reads with exactly those Tesseract languages and records which it used. Dates are recognised by their labels in English, French, Spanish, Portuguese and German, matched without accents since OCR drops them; in other languages the text is still read and numeric dates found.
- **Habits and goals.** A habit is due every day, on chosen weekdays, or a number of times a week. The habits due today make up the daily checklist on Today, where new ones can be typed straight in (they repeat daily) and taken off again (archived, with their history kept). Check-ins are stored as local calendar days, so a tick at 23:30 belongs to that evening wherever the server is; ticks can be added up to 7 days back. A streak counts due days in a row (whole weeks for times-a-week habits), and today not being ticked yet doesn't break it. A habit's optional nudge is a normal repeating reminder that closes itself without notifying when the habit is already done (or the week's target met), and pressing Done on it ticks the habit. A goal's progress comes from its number if it tracks one (it can go down, like 82 → 75 kg), otherwise from its milestones and linked tasks. Its pace compares that progress with the share of time gone between the day it was set and its target date.
- **Money.** Spending and income are written down by hand: a line like "45 lunch", "GH₵30 trotro" or "+2000 salary" is read for the amount, and the category guessed from the words. Amounts are stored as integers in the currency's smallest unit, and each entry keeps its own currency, so changing the account's currency (guessed from the browser's region at first, changeable in Settings) never reinterprets old entries; totals are per currency. A budget is a monthly limit for one category, and the month's budgets are compared only with spending in those categories. A bill has a due date, an optional repeat and an optional reminder some days before at 09:00. Paying one records the spending and moves it to its next due date, counted from the original day so a bill due on the 31st falls on 28 February and is back on the 31st in March.
- **Households.** A person can start a household (or join one) and invite up to seven others by email. An invitation is accepted inside the app by the account with that confirmed address, so it needs no secret link, and inviting answers the same whether or not the address has an account. An area's owner can share it with the household: everything in it (tasks, events, notes, bills) is then visible to and editable by every member, whoever added it. A single document can be shared read-only. Reminders, habits, goals and spending stay private; on a shared event each member sets their own reminder. A shared bill reminds every member (at 09:00 in their own time zone), and paying it records the spending for whoever paid and clears the reminder for everyone. Access is decided in one place (`apps/web/src/server/access.ts`). Someone else's item can only move between shared areas. Someone leaving chooses whether to take what they added to shared areas with them (the default) or leave it for the household; someone removed takes theirs; when an area stops being shared, everyone takes back what they added to it. Subtasks always stay with their parent task, and reminders on things a person can no longer open are removed. If the owner leaves, the longest-standing member takes over.
- **Shared notes.** An open note refreshes every 20 seconds and takes in changes made elsewhere when it has no unsaved edits. Each save says which version it was made on; if the note changed since, the save is refused and the person chooses to keep their version or switch to the other one, so nobody's words are overwritten silently.
- **Worker status.** The worker writes a heartbeat every 30 seconds. In development the app shows a banner when the worker isn't running (or can't send email or fire reminders), and Settings tells everyone when email is delayed.
- **Email.** The web app writes each email to an `email_outbox` table and `NOTIFY`s the worker, which sends it over SMTP. If the mail server is down or rate-limits, it retries after 1 minute, 5 minutes, 30 minutes, 2 hours and 6 hours; an address the server refuses is marked failed at once. Bodies are deleted once sent, so reset links don't stay in the database. Every 30 seconds the worker calls `POST /api/internal/tick` (authenticated with `WORKER_SECRET`), which fires due reminders with the same rules the app uses (repeats, event reminders) and queues their emails.
- **On a phone.** LifePilot is a web app that installs: on Android, Chrome offers "Install app" (or ⋮ → Add to Home screen); on iPhone, Safari's Share → Add to Home Screen. It then opens full screen from its own icon (`app/manifest.ts`, `app/apple-icon.png`, `public/icons`). A service worker (`public/sw.js`) shows push notifications and stands in an offline page when there's no connection; it caches nothing else, so the app is always current.
- **Push notifications.** Each device that turns notifications on (Settings → Notifications) gives a push address at its browser's push service (Google's, Apple's, Mozilla's or Microsoft's; addresses anywhere else are refused). The tick sends reminders nobody saw in an open tab there, encrypted with `web-push`: one notification per reminder with Done and Snooze buttons where the system shows them, or one list when more than three came due together. Quiet hours skip push (the reminders wait in the app). A device whose address the push service says is gone is forgotten. On iPhone and iPad this works from the Home Screen app (iOS 16.4 or later). Signing out turns it off on that device. With the GitHub tick, reminders arrive up to about 7 minutes late: 2 minutes for an open tab to show them, then the next 5-minute run.
- **Security.** Mutating API calls must come from the app's own origin. Sign-in and sign-up are rate-limited. Every query is scoped to the signed-in user. Data export and account deletion are recorded in the audit log, and the deletion record keeps no personal details.

## Not built yet

- Reminders reach you in the app (with a sound: soft chime, bell or gentle beep, chosen in Settings and silent in quiet hours), as notifications on phones and computers, and by email. Sounds are made in the browser with the Web Audio API, so there are no audio files; browsers only allow them once the page has been clicked or typed on, and until then a reminder shows silently.
- LifePilot needs a connection: without one it shows an offline page. Working offline and syncing later isn't built.
- Email from a personal Gmail account is fine for a small number of users. Past a few hundred emails a day, or to send from your own domain with SPF and DKIM set up, you'll want a proper sending service.
- Still to come: see [ROADMAP.md](ROADMAP.md), including the assistant, the Expo mobile app, and bank and mobile money import. Money is entered by hand; there is no bank or mobile money import yet.
