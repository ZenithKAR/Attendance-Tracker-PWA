import { describe, expect, it } from "vitest";
import {
  computeSubjectStats,
  countRemaining,
  getActiveVersion,
  isHoliday,
  slotsForDate,
} from "./attendanceMath";
import { addDays, getDayOfWeek, formatISODateInTimezone } from "./dates";
import type {
  AttendanceLog,
  Semester,
  Subject,
  TimetableVersion,
} from "../types/attendance";

const BASE_TS = "2026-01-01T00:00:00.000Z";

function makeSemester(overrides: Partial<Semester> = {}): Semester {
  return {
    id: "sem-1",
    user_id: "user-1",
    name: "Spring 2026",
    start_date: "2026-01-05",
    end_date: "2026-01-16",
    target_pct: 75,
    holidays: [],
    created_at: BASE_TS,
    updated_at: BASE_TS,
    deleted_at: null,
    ...overrides,
  };
}

function makeSubject(overrides: Partial<Subject> = {}): Subject {
  return {
    id: "sub-1",
    user_id: "user-1",
    semester_id: "sem-1",
    name: "Physics",
    code: "PHY101",
    baseline_attended: 0,
    baseline_total: 0,
    baseline_date: null,
    created_at: BASE_TS,
    updated_at: BASE_TS,
    deleted_at: null,
    ...overrides,
  };
}

function makeLog(
  date: string,
  status: AttendanceLog["status"],
  slotId = "slot-1",
  subjectId = "sub-1",
): AttendanceLog {
  return {
    id: `log-${date}-${slotId}-${status}`,
    user_id: "user-1",
    subject_id: subjectId,
    date,
    slot_id: slotId,
    slot_index: 0,
    start_time: "09:00",
    status,
    created_at: BASE_TS,
    updated_at: BASE_TS,
    deleted_at: null,
  };
}

function makeVersion(
  effectiveFrom: string,
  slots: TimetableVersion["slots"],
  id = `ver-${effectiveFrom}`,
): TimetableVersion {
  return {
    id,
    user_id: "user-1",
    semester_id: "sem-1",
    effective_from: effectiveFrom,
    slots,
    created_at: BASE_TS,
    updated_at: BASE_TS,
    deleted_at: null,
  };
}

describe("attendanceMath", () => {
  it("handles T = 0 (noData)", () => {
    const stats = computeSubjectStats({
      subject: makeSubject(),
      semester: makeSemester({ start_date: "2026-01-05", end_date: "2026-01-05" }),
      versions: [],
      logs: [],
      today: "2026-01-05",
    });
    expect(stats.noData).toBe(true);
    expect(stats.conducted).toBe(0);
    expect(stats.attended).toBe(0);
    expect(stats.currentPct).toBe(0);
    expect(stats.isSafe).toBe(true);
    expect(stats.safeBunks).toBe(0);
    expect(stats.recoveryClasses).toBe(0);
    expect(stats.needed).toBe(0);
    expect(stats.shortEvenIfAllAttended).toBe(false);
    expect(stats.maxAchievablePct).toBe(0);
  });

  it("handles A = T (100% attendance)", () => {
    const stats = computeSubjectStats({
      subject: makeSubject({ baseline_attended: 12, baseline_total: 12 }),
      semester: makeSemester({ start_date: "2026-01-05", end_date: "2026-01-05" }),
      versions: [],
      logs: [],
      today: "2026-01-05",
    });
    expect(stats.currentPct).toBe(100);
    expect(stats.isSafe).toBe(true);
    expect(stats.safeBunks).toBe(4); // floor((1200 - 900)/75) = 4
    expect(stats.recoveryClasses).toBe(0);
  });

  it("handles exact 75% boundary with integer precision (A=3,T=4 and A=30,T=40)", () => {
    const small = computeSubjectStats({
      subject: makeSubject({ baseline_attended: 3, baseline_total: 4 }),
      semester: makeSemester({ end_date: "2026-01-05" }),
      versions: [],
      logs: [],
      today: "2026-01-05",
    });
    expect(small.isSafe).toBe(true);
    expect(small.safeBunks).toBe(0);
    expect(small.recoveryClasses).toBe(0);

    const exact40 = computeSubjectStats({
      subject: makeSubject({ baseline_attended: 30, baseline_total: 40 }),
      semester: makeSemester({ end_date: "2026-01-05" }),
      versions: [],
      logs: [],
      today: "2026-01-05",
    });
    expect(exact40.isSafe).toBe(true);
    expect(exact40.safeBunks).toBe(0);
    expect(exact40.needed).toBe(0);
  });

  it("handles just below 75% and computes immediate recovery accurately", () => {
    const stats = computeSubjectStats({
      subject: makeSubject({ baseline_attended: 29, baseline_total: 40 }),
      semester: makeSemester({ end_date: "2026-01-05" }),
      versions: [],
      logs: [],
      today: "2026-01-05",
    });
    expect(stats.isSafe).toBe(false);
    expect(stats.safeBunks).toBe(0);
    // (29 + 4) / (40 + 4) = 33 / 44 = 75%
    expect(stats.recoveryClasses).toBe(4);
    expect(stats.notRecoverable).toBe(false);
  });

  it("computes safe bunks correctly when well above target", () => {
    const stats = computeSubjectStats({
      subject: makeSubject({ baseline_attended: 18, baseline_total: 20 }),
      semester: makeSemester({ target_pct: 75, end_date: "2026-01-05" }),
      versions: [],
      logs: [],
      today: "2026-01-05",
    });
    // 18 / 24 = 75% -> 4 safe bunks
    expect(stats.safeBunks).toBe(4);
    expect(stats.needed).toBe(0);
  });

  it("guards target_pct = 100 without division by zero", () => {
    const missed = computeSubjectStats({
      subject: makeSubject({ baseline_attended: 4, baseline_total: 5 }),
      semester: makeSemester({ target_pct: 100, end_date: "2026-01-05" }),
      versions: [],
      logs: [],
      today: "2026-01-05",
    });
    expect(missed.isSafe).toBe(false);
    expect(missed.notRecoverable).toBe(true);
    expect(missed.recoveryClasses).toBe(Number.POSITIVE_INFINITY);
    expect(Number.isNaN(missed.recoveryClasses)).toBe(false);
    expect(missed.shortEvenIfAllAttended).toBe(true);
    expect(missed.maxAchievablePct).toBeCloseTo(80);
  });

  it("excludes CANCELLED logs from T and A", () => {
    const stats = computeSubjectStats({
      subject: makeSubject(),
      semester: makeSemester({ end_date: "2026-01-10" }),
      versions: [],
      logs: [
        makeLog("2026-01-05", "PRESENT"),
        makeLog("2026-01-06", "ABSENT"),
        makeLog("2026-01-07", "CANCELLED"),
        makeLog("2026-01-08", "CANCELLED"),
      ],
      today: "2026-01-10",
    });
    expect(stats.conducted).toBe(2);
    expect(stats.attended).toBe(1);
    expect(stats.cancelled).toBe(2);
    expect(stats.currentPct).toBe(50);
  });

  it("adds baseline + logs and ignores logs on or before baseline_date", () => {
    const stats = computeSubjectStats({
      subject: makeSubject({
        baseline_attended: 8,
        baseline_total: 10,
        baseline_date: "2026-01-06",
      }),
      semester: makeSemester({ end_date: "2026-01-10" }),
      versions: [],
      logs: [
        makeLog("2026-01-05", "ABSENT"), // before baseline -> ignored
        makeLog("2026-01-06", "ABSENT"), // on baseline -> ignored
        makeLog("2026-01-07", "PRESENT"), // after -> counted
        makeLog("2026-01-08", "ABSENT"), // after -> counted
      ],
      today: "2026-01-10",
    });
    expect(stats.conducted).toBe(12);
    expect(stats.attended).toBe(9);
    expect(stats.currentPct).toBe(75);
    expect(stats.safeBunks).toBe(0);
  });

  it("excludes holidays in R and slotsForDate, and includes semester end_date", () => {
    // 2026-01-05 is Monday (1)
    const semester = makeSemester({
      start_date: "2026-01-05",
      end_date: "2026-01-12", // next Monday inclusive
      holidays: ["2026-01-07"], // Wednesday
    });
    const version = makeVersion("2026-01-05", [
      { slot_id: "s-mon", day_of_week: 1, subject_id: "sub-1", start_time: "09:00", end_time: "10:00" },
      { slot_id: "s-wed", day_of_week: 3, subject_id: "sub-1", start_time: "09:00", end_time: "10:00" },
    ]);

    expect(isHoliday("2026-01-07", semester)).toBe(true);
    expect(slotsForDate("2026-01-07", semester, [version])).toEqual([]);

    // today = Monday 2026-01-05 -> tomorrow is Tue 06 through Mon 12 inclusive.
    // Wed 07 is holiday (skipped), Mon 12 IS included -> R = 1.
    expect(countRemaining("sub-1", "2026-01-05", semester, [version])).toBe(1);
  });

  it("sets shortEvenIfAllAttended and maxAchievablePct when Needed > R", () => {
    const semester = makeSemester({
      start_date: "2026-01-05",
      end_date: "2026-01-09",
      target_pct: 75,
    });
    // Remaining on Tue 06 and Thu 08 -> R = 2
    const version = makeVersion("2026-01-05", [
      { slot_id: "s-tue", day_of_week: 2, subject_id: "sub-1", start_time: "09:00", end_time: "10:00" },
      { slot_id: "s-thu", day_of_week: 4, subject_id: "sub-1", start_time: "09:00", end_time: "10:00" },
    ]);
    const stats = computeSubjectStats({
      subject: makeSubject({ baseline_attended: 2, baseline_total: 8 }),
      semester,
      versions: [version],
      logs: [],
      today: "2026-01-05",
    });
    // T = 8, A = 2, R = 2 -> T_final = 10, Req = ceil(7.5) = 8, Needed = 6 > R(2)
    expect(stats.remaining).toBe(2);
    expect(stats.totalFinal).toBe(10);
    expect(stats.requiredTotal).toBe(8);
    expect(stats.needed).toBe(6);
    expect(stats.shortEvenIfAllAttended).toBe(true);
    expect(stats.maxAchievablePct).toBeCloseTo(40);
  });

  it("switches timetable versions mid-semester without touching past logs", () => {
    const semester = makeSemester({
      start_date: "2026-01-05", // Mon
      end_date: "2026-01-11",   // Sun
      target_pct: 75,
    });
    // Version 1 (effective Mon 05): Mon, Tue, Wed
    const v1 = makeVersion("2026-01-05", [
      { slot_id: "v1-mon", day_of_week: 1, subject_id: "sub-1", start_time: "09:00", end_time: "10:00" },
      { slot_id: "v1-tue", day_of_week: 2, subject_id: "sub-1", start_time: "09:00", end_time: "10:00" },
      { slot_id: "v1-wed", day_of_week: 3, subject_id: "sub-1", start_time: "09:00", end_time: "10:00" },
    ]);
    // Version 2 (effective Thu 08): Thu, Fri, Sat, Sun (4 classes)
    const v2 = makeVersion("2026-01-08", [
      { slot_id: "v2-thu", day_of_week: 4, subject_id: "sub-1", start_time: "10:00", end_time: "11:00" },
      { slot_id: "v2-fri", day_of_week: 5, subject_id: "sub-1", start_time: "10:00", end_time: "11:00" },
      { slot_id: "v2-sat", day_of_week: 6, subject_id: "sub-1", start_time: "10:00", end_time: "11:00" },
      { slot_id: "v2-sun", day_of_week: 0, subject_id: "sub-1", start_time: "10:00", end_time: "11:00" },
    ]);

    expect(getActiveVersion("2026-01-04", [v1, v2])).toBeNull();
    expect(getActiveVersion("2026-01-06", [v1, v2])?.id).toBe(v1.id);
    expect(getActiveVersion("2026-01-08", [v1, v2])?.id).toBe(v2.id);

    // today = Mon 05 -> Tue 06 (v1), Wed 07 (v1), Thu 08..Sun 11 (v2) => 2 + 4 = 6
    const stats = computeSubjectStats({
      subject: makeSubject(),
      semester,
      versions: [v1, v2],
      logs: [makeLog("2026-01-05", "PRESENT", "v1-mon")],
      today: "2026-01-05",
    });
    expect(stats.conducted).toBe(1);
    expect(stats.attended).toBe(1);
    expect(stats.remaining).toBe(6);
  });

  it("handles date boundaries in IST (UTC+5:30) with zero UTC shift", () => {
    // 2026-01-05T00:15:00+05:30 is 2026-01-04T18:45:00Z in UTC!
    const earlyMorningIST = new Date("2026-01-05T00:15:00+05:30");
    const istDate = formatISODateInTimezone(earlyMorningIST, "Asia/Kolkata");
    expect(istDate).toBe("2026-01-05");
    expect(getDayOfWeek(istDate)).toBe(1); // Monday
    expect(addDays(istDate, 1)).toBe("2026-01-06");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});
