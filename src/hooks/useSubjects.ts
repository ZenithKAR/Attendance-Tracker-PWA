import { useCallback } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { subjectRepo } from "../db/repositories";
import { useAuth } from "./useAuth";
import { useSemester } from "./useSemester";
import type { ISODate, Subject } from "../types/attendance";

export function useSubjects() {
  const { user } = useAuth();
  const { activeSemester } = useSemester();
  const userId = user?.id ?? null;
  const semesterId = activeSemester?.id ?? null;

  const subjects = useLiveQuery(
    async () => {
      if (!userId || !semesterId) return [];
      return subjectRepo.listBySemester(userId, semesterId);
    },
    [userId, semesterId],
    [],
  );

  const addSubject = useCallback(
    async (input: {
      name: string;
      code: string;
      baseline_attended?: number;
      baseline_total?: number;
      baseline_date?: ISODate | null;
    }) => {
      if (!userId || !semesterId) {
        throw new Error("No active semester available.");
      }
      return subjectRepo.create(userId, { ...input, semester_id: semesterId });
    },
    [userId, semesterId],
  );

  const updateSubject = useCallback(
    async (
      id: string,
      patch: Partial<
        Pick<Subject, "name" | "code" | "baseline_attended" | "baseline_total" | "baseline_date">
      >,
    ) => {
      return subjectRepo.update(id, patch);
    },
    [],
  );

  const deleteSubject = useCallback(async (id: string) => {
    return subjectRepo.softDelete(id);
  }, []);

  return { subjects, addSubject, updateSubject, deleteSubject };
}
