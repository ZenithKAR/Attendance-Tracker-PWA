import { deleteMeta, getMeta, setMeta } from "../db/schema";
import { pushSubRepo, settingsRepo } from "../db/repositories";
import {
  isPushSupported,
  subscribeToPush,
  unsubscribeFromPush,
} from "../lib/push";
import { getSupabaseClient, isDemoMode } from "../lib/supabase";
import { isValidNotifyTime } from "../lib/dates";
import type { AuthUser, PushSubscriptionRecord, TimeHHMM } from "../types/attendance";

const PENDING_PUSH_SUB_KEY = "pending_push_subscription_endpoint";

/**
 * Push subscriptions are device-local: upsert directly to Supabase on `endpoint`
 * when online, otherwise store the endpoint marker in Dexie meta to retry later.
 * Never pulls other devices' push subscriptions into Dexie.
 */
async function syncDevicePushSubscription(
  record: PushSubscriptionRecord,
): Promise<boolean> {
  if (isDemoMode) return true;
  const client = getSupabaseClient();
  if (!client || (typeof navigator !== "undefined" && !navigator.onLine)) {
    await setMeta(PENDING_PUSH_SUB_KEY, record.endpoint);
    return false;
  }

  const { error } = await client.from("push_subscriptions").upsert(
    {
      id: record.id,
      user_id: record.user_id,
      endpoint: record.endpoint,
      p256dh: record.p256dh,
      auth: record.auth,
      user_agent: record.user_agent,
      created_at: record.created_at,
      updated_at: record.updated_at,
    },
    { onConflict: "endpoint" },
  );

  if (error) {
    await setMeta(PENDING_PUSH_SUB_KEY, record.endpoint);
    return false;
  }

  await deleteMeta(PENDING_PUSH_SUB_KEY);
  return true;
}

export async function flushPendingPushSubscription(user: AuthUser): Promise<void> {
  if (user.mode !== "supabase" || user.isGuest || isDemoMode) return;
  const endpoint = await getMeta(PENDING_PUSH_SUB_KEY);
  if (!endpoint) return;
  const subs = await pushSubRepo.listForUser(user.id);
  const match = subs.find((s) => s.endpoint === endpoint);
  if (!match) {
    await deleteMeta(PENDING_PUSH_SUB_KEY);
    return;
  }
  await syncDevicePushSubscription(match);
}

/**
 * Explicitly enable the single daily end-of-day reminder.
 * Must only be invoked from a direct button tap.
 */
export async function enableDailyReminders(user: AuthUser): Promise<{
  synced: boolean;
  message: string;
}> {
  if (isDemoMode) {
    return {
      synced: false,
      message: "Push delivery is disabled in demo mode. Notification time is still saved locally.",
    };
  }
  if (!isPushSupported()) {
    throw new Error("Push notifications are not supported in this browser.");
  }

  const serialized = await subscribeToPush();
  const record = await pushSubRepo.upsertLocal(user.id, serialized);
  const synced = await syncDevicePushSubscription(record);

  return {
    synced,
    message: synced
      ? "Daily reminder enabled on this device."
      : "Enabled locally. Will register with cloud when you are back online.",
  };
}

export async function disableDailyReminders(user: AuthUser): Promise<void> {
  const endpoint = await unsubscribeFromPush();
  if (!endpoint) return;
  await pushSubRepo.removeByEndpoint(endpoint);
  await deleteMeta(PENDING_PUSH_SUB_KEY);

  if (!isDemoMode && user.mode === "supabase" && !user.isGuest) {
    const client = getSupabaseClient();
    if (client && (typeof navigator === "undefined" || navigator.onLine)) {
      await client
        .from("push_subscriptions")
        .delete()
        .eq("user_id", user.id)
        .eq("endpoint", endpoint);
    }
  }
}

export async function updateNotifyTime(
  userId: string,
  notifyTime: TimeHHMM,
): Promise<void> {
  if (!isValidNotifyTime(notifyTime)) {
    throw new Error("Reminder time must be between 16:00 and 17:00.");
  }
  await settingsRepo.update(userId, { notify_time: notifyTime });
}
