# LifePilot roadmap

Features to add later, so they aren't forgotten. Each has a short description of what it is and the main things to think about when building it. The order is a suggestion, not a commitment.

## Money

### Mobile money import

Bring MTN MoMo, Telecel Cash and AirtelTigo Money transactions into Money without typing them in. Ways to do it, from easiest to hardest:

- **Statement upload.** The person downloads their mobile money statement (PDF or CSV, where the provider offers one) and uploads it. The worker reads it the way it reads documents now, and LifePilot shows the transactions it found for the person to check before adding them.
- **Reading the SMS alerts (Android only, in the mobile app).** Every transfer, payment and cash-out sends a text with the amount, the other party and the balance. With the person's permission the app reads those messages and suggests entries. iPhones don't let apps read SMS, so there it would mean pasting or sharing the message into LifePilot.
- **The providers' APIs.** MTN's MoMo API is for businesses collecting and sending payments, not for reading a person's own history, so it probably isn't the route for this. Check again before building, since that may change.

Whichever way: skip transactions already entered (same amount, day and other party), guess the category from the description and remember the person's corrections, keep transfer fees as their own entries, and never store the PIN or anything that can move money.

### Bank import

Bring bank account and card transactions in automatically.

- **Statement upload first.** Most Ghanaian banks let customers download statements as PDF or CSV (and some as OFX). Read them in the worker, match them against what's already entered, and let the person confirm.
- **Bank alert emails and SMS.** Banks send an alert for every debit and credit. Forwarding them to a LifePilot address, or reading them on the phone, gives near-real-time entries without connecting to the bank.
- **Open banking providers later.** Services like Mono and Okra connect to bank accounts with the customer's consent. Check which Ghanaian banks they cover, what they cost per connection, and their data protection terms before choosing one.

Keep the import reviewable: nothing is added until the person confirms, and every imported entry records where it came from so it can be undone.

### Shared household money

Today only bills can be shared. Possible next steps: a shared household budget, splitting a payment between members ("Kofi owes you GH₵50"), and seeing what each member paid towards shared bills.

### Recurring income and spending

Salary, rent received, subscriptions: entries that repeat and are added on their own each period, with the option to adjust the amount when it differs.

## The assistant

A helper that runs on a free local model through Ollama, so data stays on the machine. It answers questions from the person's own data ("When does my passport expire?", "How much did I spend on transport last month?") and shows the sources for every answer. Anything it wants to do (create a task, set a reminder) is shown first and only happens once the person confirms. The app must keep working fully without it.

## Household

### Assigning tasks to a member

Let a task in a shared area be assigned to someone ("Kofi: buy gas"). Assigned tasks would show in that person's Today and be included in their day plan; today the planner only plans the person's own tasks.

### Live co-editing of notes

Two people editing the same shared note at once are now warned and asked which version to keep. A step further is editing together live, with each person's changes merged as they type (a CRDT library such as Yjs). Only worth it if households often edit the same note at the same time.

## Mobile app

LifePilot already installs on phones as a web app, with push notifications for reminders and an offline page. Still to come: capturing and ticking things off without a connection (saved on the phone and sent when it's back), and a native Expo app for Android and iPhone sharing the logic in `packages/core`, needed for the mobile money SMS reading above.

## Running it for real

### Hosting: what's left

The web app runs on Vercel with a Neon database and a Backblaze bucket (see "Hosting on Vercel" in the README). Still to do:

- **Document reading without a computer switched on.** OCR needs the Python worker, which Vercel can't run. Host it somewhere it runs all the time (Railway, Render, Fly.io; about $5 a month), or move text extraction into a service that can.
- **Uploads over 4 MB on Vercel.** Vercel refuses larger request bodies. Uploading straight to the bucket would lift the limit, but files are encrypted on the server before they're stored, so that needs encryption in the browser or a short-lived upload area that the worker encrypts from.
- **A dependable clock.** GitHub's scheduled jobs can run a few minutes late and pause after 60 days without activity in the repository. A paid Vercel plan (scheduled jobs every minute) or the always-on worker would make reminder emails punctual.
- **Backups** of the database (Neon keeps a short history on the free plan) and of `DOCUMENTS_KEY`.

### Email from your own domain

Personal Gmail allows about 500 emails a day and sends from a gmail.com address. For a real launch, send from the product's domain through a transactional email service, with SPF, DKIM and DMARC set up so emails don't land in spam. Only the `SMTP_` settings change.
