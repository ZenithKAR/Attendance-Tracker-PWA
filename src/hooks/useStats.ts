import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { attendanceRepo } from "../db/repositories";
import { computeSubjectStats } from "../lib/attendanceMath";
import { getTodayISO } from "../lib/dates";
import { useAuth } from "./useAuth";
import { useSemester } from "./useSemester";
import { useSubjects } from "./useSubjects";
import { useTimetable } from "./useTimetable";
import type { AttendanceLog, Subject, SubjectStats } from "../types/attendance";

export interface SubjectWithStats {
  subject: Subject;
  stats: SubjectStats;
}

export function useStats(): {
  items: SubjectWithStats[];
  logs: AttendanceLog[];
  today: string;
} {
  const { user } = useAuth();
  const { activeSemester } = useSemester();
  const { subjects } = useSubjects();
  const { versions } = useTimetable();
  const userId = user?.id ?? null;

  const logs = useLiveQuery(
    async () => {
      if (!userId) return [];
      return attendanceRepo.listByUser(userId);
    },
    [userId],
    [],
  );

  const today = getTodayISO();

  const items = useMemo<SubjectWithStats[]>(() => {
    if (!activeSemester) return [];
    return subjects.map((subject) => ({
      subject,
      stats: computeSubjectStats({
        subject,
        semester: activeSemester,
        versions,
        logs,
        today,
      }),
    }));
  }, [activeSemester, subjects, versions, logs, today]);

  return { items, logs, today };
}
