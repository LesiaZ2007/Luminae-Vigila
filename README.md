# Luminae Vigila

An all-purpose student planner: calendar, tasks, notes, coursework, focus timer, and an AI assistant in one interface, with Google Calendar and Canvas LMS pulled into the same view.

Offline-first and usable without an account — everything lives in the browser until you choose to sign in for cross-device sync or connect Google Calendar / Canvas.

Live at **[luminae-vigila.vercel.app](https://luminae-vigila.vercel.app)**.

## Features

- **Calendar** — Week, month, and day views (FullCalendar) with recurrence, reminders, categories, and Google Calendar sync
- **Tasks & Coursework** — Lists, priorities, due dates, Canvas LMS assignments/grades, and class schedules
- **Notes** — Rich-text notes (TipTap) with highlights, checklists, and images
- **Corvus Assistant** — Built-in assistant powered by Groq (`GROQ_API_KEY`)
- **Focus & Study Tools** — Focus timer, study time tracking, search, agenda, keyboard shortcuts, and import/export
- **Offline & Sync** — Local browser storage with optional Neon Postgres sync and Web Push notifications (PWA)

## Tech Stack

- **Framework:** Next.js (App Router), React 19, Tailwind CSS v4
- **UI & Editors:** FullCalendar, TipTap, Lucide Icons, `next-themes`
- **Backend & Sync:** Neon Postgres (`@neondatabase/serverless`), Google Calendar API, Groq SDK, Web Push (`web-push`)
- **Deployment:** Vercel and Cloudflare Workers (`@opennextjs/cloudflare`)
- **Testing:** Vitest, Testing Library

## Running Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. The app runs with no environment variables at all; credentials are only needed for sign-in, sync, Corvus, Google Calendar, and Web Push.

### Optional Environment Variables (`.env.local`)

- `DATABASE_URL` — Neon Postgres connection string (apply [`schema.sql`](schema.sql) with `psql $DATABASE_URL -f schema.sql`)
- `SESSION_SECRET` — Session signing key for sign-in
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` — Google OAuth and Calendar sync
- `GROQ_API_KEY` (and optional `CORVUS_MODEL`) — Corvus assistant
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` — Web Push notifications
- `CRON_SECRET` — Shared secret for scheduled reminder/digest jobs

## Scripts

```bash
npm run dev          # Start local Next.js dev server
npm run build        # Production build
npm run test         # Run Vitest tests
npm run lint         # Run ESLint
npm run cf:preview   # Build and preview locally on Cloudflare Workers
npm run cf:deploy    # Build and deploy to Cloudflare Workers
```

## Documentation

- [Detailed Behavior & Architecture Guide](docs/GUIDE.md) — in-depth notes on every feature, sync design, and implementation decisions
- [Notifications](docs/NOTIFICATIONS.md)
- [Android TWA & Widget](docs/TWA-ANDROID-WIDGET.md)
