import { useCallback, useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { timetableRepo } from "../db/repositories";
import { getActiveVersion } from "../lib/attendanceMath";
import { getTodayISO } from "../lib/dates";
import { renewTimetableVersion } from "../services/timetableService";
import { useAuth } from "./useAuth";
import { useSemester } from "./useSemester";
import type { ISODate, TimetableSlot } from "../types/attendance";

export function useTimetable() {
  const { user } = useAuth();
  const { activeSemester } = useSemester();
  const userId = user?.id ?? null;
  const semesterId = activeSemester?.id ?? null;

  const versions = useLiveQuery(
    async () => {
      if (!userId || !semesterId) return [];
      return timetableRepo.listBySemester(userId, semesterId);
    },
    [userId, semesterId],
    [],
  );

  const today = getTodayISO();
  const activeVersion = useMemo(() => getActiveVersion(today, versions), [today, versions]);

  const renew = useCallback(
    async (effectiveFrom: ISODate, slots: TimetableSlot[]) => {
      if (!userId || !semesterId) {
        throw new Error("No active semester available.");
      }
      return renewTimetableVersion(userId, semesterId, effectiveFrom, slots);
    },
    [userId, semesterId],
  );

  const deleteVersion = useCallback(async (id: string) => {
    await timetableRepo.softDeleteVersion(id);
  }, []);

  return { versions, activeVersion, renew, deleteVersion };
}
