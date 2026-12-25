import { useCallback, useEffect, useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { attendanceRepo } from "../db/repositories";
import { slotsForDate } from "../lib/attendanceMath";
import {
  addDays,
  eachDateInclusive,
  getCurrentTimeHHMM,
  getTodayISO,
} from "../lib/dates";
import { useAuth } from "./useAuth";
import { useSemester } from "./useSemester";
import { useSubjects } from "./useSubjects";
import { useTimetable } from "./useTimetable";
import type { AttendanceStatus, ScheduledClassItem } from "../types/attendance";

/**
 * Computes Pending Confirmations LOCALLY on every app open & resume (never depends on push):
 * - Past dates from max(semester.start_date, today - 14 days) through yesterday,
 *   strictly AFTER `subject.baseline_date` if set.
 * - Today's classes whose `end_time` has already passed.
 * - Holidays are automatically skipped by `slotsForDate`.
 * - Any scheduled slot with no existing attendance_log appears here.
 */
export function usePending() {
  const { user } = useAuth();
  const { activeSemester } = useSemester();
  const { subjects } = useSubjects();
  const { versions } = useTimetable();
  const userId = user?.id ?? null;

  // Refresh clock marker on visibility resume so newly-ended classes appear promptly
  const [clockTick, setClockTick] = useState(0);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        setClockTick((t) => t + 1);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    const id = setInterval(() => setClockTick((t) => t + 1), 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(id);
    };
  }, []);

  const logs = useLiveQuery(
    async () => {
      if (!userId) return [];
      return attendanceRepo.listByUser(userId);
    },
    [userId],
    [],
  );

  const pending = useMemo<ScheduledClassItem[]>(() => {
    void clockTick;
    if (!activeSemester) return [];

    const now = new Date();
    const today = getTodayISO(now);
    const currentHHMM = getCurrentTimeHHMM(now);
    const floorDate = addDays(today, -14);
    const startDate =
      activeSemester.start_date > floorDate ? activeSemester.start_date : floorDate;
    const endDate = today < activeSemester.end_date ? today : activeSemester.end_date;
    if (startDate > endDate) return [];

    const subjectMap = new Map(subjects.map((s) => [s.id, s]));
    const loggedKeys = new Set(
      logs.map((l) => `${l.subject_id}|${l.date}|${l.slot_id}`),
    );

    const results: ScheduledClassItem[] = [];
    const dates = eachDateInclusive(startDate, endDate);

    for (const date of dates) {
      const slots = slotsForDate(date, activeSemester, versions);
      for (let idx = 0; idx < slots.length; idx++) {
        const slot = slots[idx];
        const subj = subjectMap.get(slot.subject_id);
        if (!subj) continue;

        // Past dates must be strictly after subject.baseline_date if set
        if (subj.baseline_date !== null && date <= subj.baseline_date) continue;

        // Today's classes only appear once end_time has passed
        if (date === today && slot.end_time > currentHHMM) continue;

        const key = `${slot.subject_id}|${date}|${slot.slot_id}`;
        if (loggedKeys.has(key)) continue;

        results.push({
          date,
          slot_id: slot.slot_id,
          slot_index: idx,
          start_time: slot.start_time,
          end_time: slot.end_time,
          subject_id: slot.subject_id,
          subject_name: subj.name,
          subject_code: subj.code,
          log: null,
        });
      }
    }

    // Newest pending date first, chronological within a date
    return results.sort((a, b) => {
      if (a.date !== b.date) return a.date > b.date ? -1 : 1;
      if (a.start_time !== b.start_time) return a.start_time < b.start_time ? -1 : 1;
      return a.slot_index - b.slot_index;
    });
  }, [activeSemester, subjects, versions, logs, clockTick]);

  const markStatus = useCallback(
    async (item: ScheduledClassItem, status: AttendanceStatus) => {
      if (!userId) return;
      await attendanceRepo.markClass({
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

  return { pending, markStatus };
}
