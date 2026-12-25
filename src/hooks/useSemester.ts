import { useCallback } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { semesterRepo } from "../db/repositories";
import { useAuth } from "./useAuth";
import type { ISODate, Semester } from "../types/attendance";

export function useSemester() {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  const semesters = useLiveQuery(
    async () => {
      if (!userId) return [];
      return semesterRepo.list(userId);
    },
    [userId],
    [],
  );

  const activeSemester: Semester | null = semesters.length > 0 ? semesters[0] : null;

  const updateSemester = useCallback(
    async (
      id: string,
      patch: Partial<Pick<Semester, "name" | "start_date" | "end_date" | "target_pct" | "holidays">>,
    ) => {
      return semesterRepo.update(id, patch);
    },
    [],
  );

  const addHoliday = useCallback(
    async (semester: Semester, date: ISODate) => {
      return semesterRepo.update(semester.id, {
        holidays: [...semester.holidays, date],
      });
    },
    [],
  );

  const removeHoliday = useCallback(
    async (semester: Semester, date: ISODate) => {
      return semesterRepo.update(semester.id, {
        holidays: semester.holidays.filter((d) => d !== date),
      });
    },
    [],
  );

  return {
    semesters,
    activeSemester,
    updateSemester,
    addHoliday,
    removeHoliday,
  };
}
