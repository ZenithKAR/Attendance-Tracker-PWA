import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import webpush from "npm:web-push@3.6.7";

/**
 * Daily end-of-day reminder Edge Function.
 * Invoked every 5 minutes by pg_cron via net.http_post with `x-cron-secret`.
 * Uses SUPABASE_SERVICE_ROLE_KEY to read users across tenants.
 *
 * NOTE: If `npm:web-push` encounters runtime issues in a future Deno deploy
 * version, replace with a Deno-native Web Push sender and note in README.md.
 */

interface UserSettingsRow {
  user_id: string;
  notify_time: string;
  timezone: string;
  last_notified_date: string | null;
}

interface SemesterRow {
  id: string;
  start_date: string;
  end_date: string;
  holidays: string[] | null;
  deleted_at: string | null;
}

interface TimetableSlot {
  slot_id: string;
  day_of_week: number;
  subject_id: string;
  start_time: string;
  end_time: string;
}

interface TimetableVersionRow {
  id: string;
  effective_from: string;
  slots: TimetableSlot[];
  updated_at: string;
  deleted_at: string | null;
}

interface PushSubRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function parseHHMM(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

function getLocalClock(now: Date, timeZone: string): {
  date: string;
  minutes: number;
  dayOfWeek: number;
} | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);

    const year = parts.find((p) => p.type === "year")?.value;
    const month = parts.find((p) => p.type === "month")?.value;
    const day = parts.find((p) => p.type === "day")?.value;
    let hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
    const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
    if (hour === 24) hour = 0;
    if (!year || !month || !day) return null;

    const date = `${year}-${month}-${day}`;
    const dayOfWeek = new Date(
      Date.UTC(Number(year), Number(month) - 1, Number(day)),
    ).getUTCDay();

    return { date, minutes: hour * 60 + minute, dayOfWeek };
  } catch {
    return null;
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const cronSecret = Deno.env.get("CRON_SECRET");
  const providedSecret = req.headers.get("x-cron-secret") ?? "";
  if (!cronSecret || !constantTimeEquals(providedSecret, cronSecret)) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const vapidPublic = Deno.env.get("VAPID_PUBLIC_KEY");
  const vapidPrivate = Deno.env.get("VAPID_PRIVATE_KEY");
  const vapidSubject = Deno.env.get("VAPID_SUBJECT") || "mailto:you@example.com";

  if (!supabaseUrl || !serviceRoleKey || !vapidPublic || !vapidPrivate) {
    return jsonResponse({ error: "Missing required server secrets." }, 500);
  }

  webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);

  const admin = createClient(supabaseUrl, serviceRoleKey);
  const now = new Date();

  const { data: settingsRows, error: settingsErr } = await admin
    .from("user_settings")
    .select("user_id, notify_time, timezone, last_notified_date");

  if (settingsErr) {
    return jsonResponse({ error: settingsErr.message }, 500);
  }

  let sent = 0;
  let skippedHoliday = 0;
  let skippedNoClasses = 0;
  let deletedSubs = 0;
  let eligibleUsers = 0;

  for (const row of (settingsRows ?? []) as UserSettingsRow[]) {
    const clock = getLocalClock(now, row.timezone || "UTC");
    if (!clock) continue;

    // Skip if already notified today in user's local timezone
    if (row.last_notified_date === clock.date) continue;

    // Match 5-minute window starting at notify_time
    const notifyMinutes = parseHHMM(row.notify_time);
    const diff = clock.minutes - notifyMinutes;
    if (diff < 0 || diff >= 5) continue;

    eligibleUsers += 1;

    // Load active semester for today
    const { data: semesters } = await admin
      .from("semesters")
      .select("id, start_date, end_date, holidays, deleted_at")
      .eq("user_id", row.user_id)
      .is("deleted_at", null)
      .lte("start_date", clock.date)
      .gte("end_date", clock.date)
      .order("start_date", { ascending: false })
      .limit(1);

    const semester = ((semesters ?? []) as SemesterRow[])[0];
    if (!semester) {
      skippedNoClasses += 1;
      continue;
    }

    const holidays = Array.isArray(semester.holidays) ? semester.holidays : [];
    if (holidays.includes(clock.date)) {
      skippedHoliday += 1;
      continue;
    }

    // Load active timetable version (greatest effective_from <= clock.date)
    const { data: versions } = await admin
      .from("timetable_versions")
      .select("id, effective_from, slots, updated_at, deleted_at")
      .eq("user_id", row.user_id)
      .eq("semester_id", semester.id)
      .is("deleted_at", null)
      .lte("effective_from", clock.date)
      .order("effective_from", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(1);

    const activeVersion = ((versions ?? []) as TimetableVersionRow[])[0];
    const todaysSlots = (activeVersion?.slots ?? []).filter(
      (s) => s.day_of_week === clock.dayOfWeek,
    );

    if (todaysSlots.length === 0) {
      skippedNoClasses += 1;
      continue;
    }

    // Load device push subscriptions for this user
    const { data: subs } = await admin
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth")
      .eq("user_id", row.user_id);

    const subList = (subs ?? []) as PushSubRow[];
    if (subList.length === 0) continue;

    const payload = JSON.stringify({
      title: "Attendance Tracker",
      body: `Confirm today's ${todaysSlots.length} class${todaysSlots.length === 1 ? "" : "es"}.`,
      url: "/review",
    });

    for (const sub of subList) {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          payload,
        );
        sent += 1;
      } catch (err: unknown) {
        const statusCode =
          typeof err === "object" && err !== null && "statusCode" in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          await admin.from("push_subscriptions").delete().eq("id", sub.id);
          deletedSubs += 1;
        }
      }
    }

    await admin
      .from("user_settings")
      .update({
        last_notified_date: clock.date,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", row.user_id);
  }

  return jsonResponse({
    ok: true,
    eligibleUsers,
    sent,
    skippedHoliday,
    skippedNoClasses,
    deletedSubs,
  });
});
