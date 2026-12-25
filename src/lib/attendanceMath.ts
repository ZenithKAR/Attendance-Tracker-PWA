import type {
  ComputeSubjectStatsInput,
  ISODate,
  Semester,
  SubjectStats,
  TimetableSlot,
  TimetableVersion,
} from "../types/attendance";
import { addDays, getDayOfWeek } from "./dates";

/**
 * Check whether `date` is marked as a holiday in the semester.
 * A holiday overrides everything: no classes and no pending confirmations.
 */
export function isHoliday(date: ISODate, semester: Pick<Semester, "holidays">): boolean {
  return semester.holidays.includes(date);
}

/**
 * Return the active timetable version for `date`: the non-deleted version with the
 * greatest `effective_from <= date`. Ties break by `updated_at` then `id` descending
 * for deterministic results. Returns `null` if no version applies on `date`.
 */
export function getActiveVersion(
  date: ISODate,
  versions: TimetableVersion[],
): TimetableVersion | null {
  let best: TimetableVersion | null = null;
  for (const v of versions) {
    if (v.deleted_at !== null) continue;
    if (v.effective_from > date) continue;
    if (
      !best ||
      v.effective_from > best.effective_from ||
      (v.effective_from === best.effective_from &&
        (v.updated_at > best.updated_at ||
          (v.updated_at === best.updated_at && v.id > best.id)))
    ) {
      best = v;
    }
  }
  return best;
}

/**
 * Return all scheduled slots for `date`, sorted chronologically by `start_time`,
 * `end_time`, and `slot_id`. Returns `[]` on holidays, outside the semester range,
 * or when no timetable version is effective on `date`.
 */
export function slotsForDate(
  date: ISODate,
  semester: Pick<Semester, "holidays" | "start_date" | "end_date">,
  versions: TimetableVersion[],
): TimetableSlot[] {
  if (date < semester.start_date || date > semester.end_date) return [];
  if (isHoliday(date, semester)) return [];

  const active = getActiveVersion(date, versions);
  if (!active) return [];

  const dow = getDayOfWeek(date);
  return active.slots
    .filter((slot) => slot.day_of_week === dow)
    .slice()
    .sort((a, b) => {
      if (a.start_time !== b.start_time) return a.start_time < b.start_time ? -1 : 1;
      if (a.end_time !== b.end_time) return a.end_time < b.end_time ? -1 : 1;
      return a.slot_id < b.slot_id ? -1 : a.slot_id > b.slot_id ? 1 : 0;
    });
}

/**
 * Count remaining scheduled classes for `subjectId` from tomorrow (`today + 1`)
 * through `semester.end_date` inclusive, skipping holidays and respecting
 * timetable version switches on each date.
 *
 * Today's unlogged classes are intentionally excluded from `R` (they are "pending").
 */
export function countRemaining(
  subjectId: string,
  today: ISODate,
  semester: Pick<Semester, "holidays" | "start_date" | "end_date">,
  versions: TimetableVersion[],
): number {
  const start = addDays(today, 1);
  if (start > semester.end_date) return 0;

  const holidaySet = new Set(semester.holidays);
  let remaining = 0;
  let cursor = start < semester.start_date ? semester.start_date : start;

  while (cursor <= semester.end_date) {
    if (!holidaySet.has(cursor)) {
      const active = getActiveVersion(cursor, versions);
      if (active) {
        const dow = getDayOfWeek(cursor);
        for (const slot of active.slots) {
          if (slot.day_of_week === dow && slot.subject_id === subjectId) {
            remaining += 1;
          }
        }
      }
    }
    cursor = addDays(cursor, 1);
  }

  return remaining;
}

/**
 * Pure attendance calculator using integer arithmetic for all threshold comparisons,
 * safe-bunk counts, recovery counts, and semester requirements to eliminate floating
 * point rounding bugs (such as 0.75 * 40).
 */
export function computeSubjectStats(input: ComputeSubjectStatsInput): SubjectStats {
  const { subject, semester, versions, logs, today } = input;
  const pct = Math.max(0, Math.min(100, Math.round(semester.target_pct)));

  let attendedLogs = 0;
  let absentLogs = 0;
  let cancelledLogs = 0;

  for (const log of logs) {
    if (log.deleted_at !== null) continue;
    if (log.subject_id !== subject.id) continue;
    if (subject.baseline_date !== null && log.date <= subject.baseline_date) continue;

    if (log.status === "PRESENT") {
      attendedLogs += 1;
    } else if (log.status === "ABSENT") {
      absentLogs += 1;
    } else if (log.status === "CANCELLED") {
      cancelledLogs += 1;
    }
  }

  const conducted = subject.baseline_total + attendedLogs + absentLogs;
  const attended = subject.baseline_attended + attendedLogs;
  const noData = conducted === 0;
  const currentPct = noData ? 0 : (attended * 100) / conducted;

  const remaining = countRemaining(subject.id, today, semester, versions);

  // Integer cross-multiplication avoids floating-point threshold bugs.
  const isSafe = attended * 100 >= pct * conducted;

  let safeBunks = 0;
  let recoveryClasses = 0;
  let notRecoverable = false;

  if (isSafe) {
    if (pct === 0) {
      safeBunks = Number.POSITIVE_INFINITY;
    } else {
      safeBunks = Math.floor((100 * attended - pct * conducted) / pct);
    }
  } else {
    if (pct >= 100) {
      recoveryClasses = Number.POSITIVE_INFINITY;
      notRecoverable = true;
    } else {
      // Integer ceil((pct * T - 100 * A) / (100 - pct))
      const denom = 100 - pct;
      const num = pct * conducted - 100 * attended;
      recoveryClasses = Math.floor((num + denom - 1) / denom);
    }
  }

  const totalFinal = conducted + remaining;
  // Integer ceil(pct * totalFinal / 100)
  const requiredTotal = Math.floor((pct * totalFinal + 99) / 100);
  const needed = Math.max(0, requiredTotal - attended);
  const shortEvenIfAllAttended = needed > remaining;
  const maxAchievablePct =
    totalFinal === 0 ? 0 : ((attended + remaining) * 100) / totalFinal;

  return {
    subjectId: subject.id,
    conducted,
    attended,
    cancelled: cancelledLogs,
    remaining,
    noData,
    currentPct,
    targetPct: pct,
    isSafe,
    safeBunks,
    recoveryClasses,
    notRecoverable,
    totalFinal,
    requiredTotal,
    needed,
    shortEvenIfAllAttended,
    maxAchievablePct,
  };
}
