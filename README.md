# Attendance Tracker PWA

Offline-first Progressive Web App for college students to track attendance across phones and laptops.

## Quick Start (Demo Mode — no Supabase required)

```bash
npm install
# Create .env.local with VITE_DEMO_MODE=true
npm run dev
```

To build and preview the production PWA (with Service Worker & offline reload):

```bash
npm run build
npx vite preview --port 4173
```

Run tests:

```bash
npm test
```

## Architecture

- **Frontend:** React + TypeScript (strict) + Vite + Tailwind CSS v4 (`@tailwindcss/vite`, no `tailwind.config.js` or PostCSS config) + `react-router-dom` + `zod`.
- **Local-First DB:** IndexedDB via Dexie.js is the single source of truth. Every UI read/write executes locally first without awaiting the network.
- **PWA:** `vite-plugin-pwa` with `strategies: "injectManifest"` and `src/sw.ts` (typechecked separately with `tsconfig.sw.json` using `lib: ["ES2022", "WebWorker"]`).
- **Cloud & Auth:** Supabase PostgreSQL with Row Level Security (RLS), email+password (primary), and email OTP / magic link (secondary).
- **Offline Sync:** Outbox queue (`sync_queue`) flushed in dependency order (`user_settings`, `semesters`, `subjects`, `timetable_versions`, `attendance_logs`) with LWW pull on `updated_at`. No Background Sync API is used.
- **Timetable Extraction:**
  - `.xlsx`, `.xls`, `.csv`: parsed offline in the browser with pinned SheetJS (`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`).
  - `.pdf`, `.png`, `.jpg`, `.jpeg`: routed to the `parse-timetable` Supabase Edge Function calling Gemini Flash with a strict JSON schema and Zod validation.
- **End-of-Day Push:** Single daily notification between `16:00` and `17:00` (user's local timezone), skipped on holidays and days with 0 scheduled classes. Tapping opens `/review`.

## Folder Layout

```text
src/lib/        attendanceMath.ts, timetableParser.ts, dates.ts, supabase.ts, push.ts
src/db/         schema.ts, repositories.ts
src/services/   syncService.ts, authService.ts, timetableService.ts, notificationService.ts
src/hooks/      useAuth.tsx, useSync.ts, useSemester.ts, useSubjects.ts, useTimetable.ts,
                useStats.ts, useToday.ts, usePending.ts, useSettings.ts
src/types/      attendance.ts (shared domain types for independent UI styling)
src/ui/         Minimal semantic placeholder screens
src/sw.ts       Service worker (precaching, NavigationRoute, push, notificationclick)
supabase/
  migrations/001_init.sql
  functions/parse-timetable/index.ts
  functions/daily-reminder/index.ts
samples/        Sample CSV and generated XLSX timetables for testing
```

## Supabase Setup

### 1. Run the Database Migration

Open your Supabase project's **SQL Editor** and execute `supabase/migrations/001_init.sql`.
This creates all tables, indexes, the natural `UNIQUE(user_id, subject_id, date, slot_id)` constraint on `attendance_logs`, `CHECK` constraints (`notify_time` in `16:00`–`17:00`, `0 <= target_pct <= 100`), the LWW `BEFORE UPDATE` trigger (returning `OLD` when stale), and RLS policies on every table.

### 2. Generate VAPID Keys

```bash
npx web-push generate-vapid-keys
```

Put the public key in both `VITE_VAPID_PUBLIC_KEY` (client) and `VAPID_PUBLIC_KEY` (Edge Function secret). Keep `VAPID_PRIVATE_KEY` strictly server-side.

### 3. Set Edge Function Secrets

```bash
supabase secrets set \
  VAPID_PUBLIC_KEY=<public_key> \
  VAPID_PRIVATE_KEY=<private_key> \
  VAPID_SUBJECT=mailto:you@example.com \
  SUPABASE_SERVICE_ROLE_KEY=<service_role_key> \
  GEMINI_API_KEY=<gemini_api_key> \
  GEMINI_MODEL=gemini-2.5-flash \
  CRON_SECRET=<long_random_secret>
```

Never prefix `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `VAPID_PRIVATE_KEY`, or `CRON_SECRET` with `VITE_`.

### 4. Deploy Edge Functions

```bash
supabase functions deploy parse-timetable
supabase functions deploy daily-reminder --no-verify-jwt
```

(`daily-reminder` verifies the shared `x-cron-secret` header instead of a user JWT.)

### 5. Enable `pg_cron` Schedule

Uncomment section 4 at the bottom of `supabase/migrations/001_init.sql`, replace `<PROJECT_REF>` and `<CRON_SECRET>`, and execute it in the SQL Editor so `daily-reminder` runs every 5 minutes.

## Environment Variables (`.env.example`)

| Variable | Side | Purpose |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Client | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Client | Supabase public anon key |
| `VITE_VAPID_PUBLIC_KEY` | Client | Public VAPID key for `pushManager.subscribe` |
| `VITE_DEMO_MODE` | Client | `true` to run with local stub auth and no-op sync |
| `VAPID_PUBLIC_KEY` | Server | Public VAPID key for `daily-reminder` |
| `VAPID_PRIVATE_KEY` | Server | Private VAPID key (secret) |
| `VAPID_SUBJECT` | Server | Contact `mailto:` URI for Web Push |
| `SUPABASE_SERVICE_ROLE_KEY` | Server | Service role key used by Edge Functions |
| `GEMINI_API_KEY` | Server | Gemini API key for PDF/image extraction |
| `GEMINI_MODEL` | Server | Optional override (defaults to `gemini-2.5-flash`) |
| `CRON_SECRET` | Server | Shared secret checked in `x-cron-secret` header |

## Assumptions & Implementation Notes

- **SheetJS source:** The pinned official tarball (`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`) installed cleanly in this environment.
- **Generated codes:** When a spreadsheet cell contains only a subject name without an explicit course code (e.g., `"Physics"`), a stable uppercase code is derived from the name and a warning is surfaced in the preview table.
- **Lab/Theory merging:** Same-code matches after stripping suffixes (`L`, `P`, `T`, `LAB`, `PR`, `TH`, `TU`) are flagged `highConfidence: true`; same-name matches (`"Physics"` + `"Physics Lab"`) are flagged `highConfidence: false`. Nothing is auto-merged — users always confirm merges in `/timetable/import`.
- **Default semester:** First launch creates a local `"Current Semester"` (`today - 30` to `today + 90`, `target_pct = 75`) so the app is immediately usable offline.
- **Rate limit persistence:** `parse-timetable` uses the `parse_rate_limits` table (with service role key) and falls back to an in-memory map if the table is unavailable.
- **Offline push subscription:** Subscriptions are device-local and NOT pulled from other devices. If subscribed while offline, the endpoint marker is saved in Dexie `meta` and flushed on the next `online` event.
- **Default `VITE_DEMO_MODE`:** In `.env.example`, `VITE_DEMO_MODE=false`. Build/preview tests in this repo used `VITE_DEMO_MODE=true`.

## Verification Limitations (Honest Status)

- **Deno Edge Functions:** `deno` is **not installed** in this local environment, so `deno check` was **not** run on `supabase/functions/parse-timetable/index.ts` or `supabase/functions/daily-reminder/index.ts`, and they were **not** live-tested against Gemini or Supabase.
- **SQL Migration:** `supabase/migrations/001_init.sql` was **not** executed against a live PostgreSQL/Supabase instance in this environment.
- **Web Push on real devices:** `daily-reminder` and `pushManager.subscribe` were **not** live-tested on iOS Home Screen PWA or Android Chrome devices.
- **`npm:web-push` in Deno:** `daily-reminder` uses `npm:web-push@3.6.7`. If your deployed Deno runtime encounters compatibility issues with `npm:web-push`, switch to a Deno-native Web Push sender and redeploy.
