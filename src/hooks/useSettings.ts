import { useCallback } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { pushSubRepo, settingsRepo } from "../db/repositories";
import {
  disableDailyReminders,
  enableDailyReminders,
  updateNotifyTime,
} from "../services/notificationService";
import { useAuth } from "./useAuth";
import type { TimeHHMM } from "../types/attendance";

export function useSettings() {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  const settings = useLiveQuery(
    async () => {
      if (!userId) return null;
      return (await settingsRepo.get(userId)) ?? null;
    },
    [userId],
    null,
  );

  const subscriptions = useLiveQuery(
    async () => {
      if (!userId) return [];
      return pushSubRepo.listForUser(userId);
    },
    [userId],
    [],
  );

  const setNotifyTime = useCallback(
    async (time: TimeHHMM) => {
      if (!userId) return;
      await updateNotifyTime(userId, time);
    },
    [userId],
  );

  const enableReminders = useCallback(async () => {
    if (!user) throw new Error("No active user.");
    return enableDailyReminders(user);
  }, [user]);

  const disableReminders = useCallback(async () => {
    if (!user) return;
    await disableDailyReminders(user);
  }, [user]);

  return {
    settings,
    hasLocalSubscription: subscriptions.length > 0,
    setNotifyTime,
    enableReminders,
    disableReminders,
  };
}
