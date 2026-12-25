import { useCallback, useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { attendanceRepo } from "../db/repositories";
import { isHoliday, slotsForDate } from "../lib/attendanceMath";
import { getTodayISO } from "../lib/dates";
import { useAuth } from "./useAuth";
import { useSemester } from "./useSemester";
import { useSubjects } from "./useSubjects";
import { useTimetable } from "./useTimetable";
import type { AttendanceLog, AttendanceStatus, ScheduledClassItem } from "../types/attendance";

export function useToday() {
  const { user } = useAuth();
  const { activeSemester } = useSemester();
  const { subjects } = useSubjects();
  const { versions } = useTimetable();
  const userId = user?.id ?? null;
  const today = getTodayISO();

  const todayLogs = useLiveQuery(
    async () => {
      if (!userId) return [];
      return attendanceRepo.listByDate(userId, today);
    },
    [userId, today],
    [],
  );

  const isTodayHoliday = useMemo(
    () => (activeSemester ? isHoliday(today, activeSemester) : false),
    [activeSemester, today],
  );

  const classes = useMemo<ScheduledClassItem[]>(() => {
    if (!activeSemester) return [];
    const subjectMap = new Map(subjects.map((s) => [s.id, s]));
    const logByKey = new Map(
      todayLogs.map((l) => [`${l.subject_id}|${l.date}|${l.slot_id}`, l]),
    );
    const slots = slotsForDate(today, activeSemester, versions);

    return slots.map((slot, index) => {
      const subj = subjectMap.get(slot.subject_id);
      return {
        date: today,
        slot_id: slot.slot_id,
        slot_index: index,
        start_time: slot.start_time,
        end_time: slot.end_time,
        subject_id: slot.subject_id,
        subject_name: subj?.name ?? "Unknown Subject",
        subject_code: subj?.code ?? "?",
        log: logByKey.get(`${slot.subject_id}|${today}|${slot.slot_id}`) ?? null,
      };
    });
  }, [activeSemester, subjects, todayLogs, today, versions]);

  const markStatus = useCallback(
    async (
      item: ScheduledClassItem,
      status: AttendanceStatus,
    ): Promise<AttendanceLog | undefined> => {
      if (!userId) return undefined;
      return attendanceRepo.markClass({
        userId,
        subjectId: item.subject_id,
        date: item.date,
        slotId: item.slot_id,
        slotIndex: item.slot_index,
        startTime: item.start_time,
        status,
      });
    },
    [userId],
  );

  const clearStatus = useCallback(async (item: ScheduledClassItem) => {
    if (!item.log) return;
    await attendanceRepo.softDelete(item.log.id);
  }, []);

  return { today, isTodayHoliday, classes, markStatus, clearStatus };
}
