import { describe, expect, it } from "vitest";
import { computeSubjectStats } from "./attendanceMath";
import { explainSummary, fmtPct, statsToSummary, summarizeOverall } from "./uiSummary";
import type { Semester, Subject } from "../types/attendance";

const BASE_TS = "2026-01-01T00:00:00.000Z";

function makeSemester(target_pct = 75): Semester {
  return {
    id: "sem-1",
    user_id: "user-1",
    name: "Sem",
    start_date: "2026-01-01",
    end_date: "2026-01-05",
    target_pct,
    holidays: [],
    created_at: BASE_TS,
    updated_at: BASE_TS,
    deleted_at: null,
  };
}

function makeSubject(id: string, attended: number, total: number): Subject {
  return {
    id,
    user_id: "user-1",
    semester_id: "sem-1",
    name: `Subject ${id}`,
    code: id.toUpperCase(),
    baseline_attended: attended,
    baseline_total: total,
    baseline_date: null,
    created_at: BASE_TS,
    updated_at: BASE_TS,
    deleted_at: null,
  };
}

describe("uiSummary", () => {
  it("floors percentage formatting so 74.96% never displays as 75.0%", () => {
    expect(fmtPct(null)).toBe("–");
    expect(fmtPct(74.96)).toBe("74.9%");
    expect(fmtPct(75)).toBe("75.0%");
  });

  it("maps noData, safe, risk, recover, and unrecoverable states accurately", () => {
    const sem = makeSemester(75);
    const noData = statsToSummary(
      computeSubjectStats({
        subject: makeSubject("s0", 0, 0),
        semester: sem,
        versions: [],
        logs: [],
        today: "2026-01-05",
      }),
    );
    expect(noData.status).toBeNull();
    expect(noData.action.kind).toBe("nodata");

    const risk = statsToSummary(
      computeSubjectStats({
        subject: makeSubject("s1", 30, 40),
        semester: sem,
        versions: [],
        logs: [],
        today: "2026-01-05",
      }),
    );
    expect(risk.status).toBe("risk");
    expect(risk.action).toEqual({ kind: "skip", count: 0 });
    expect(explainSummary(risk, 75)).toContain("Missing the next class");

    const belowUnrecoverable = statsToSummary(
      computeSubjectStats({
        subject: makeSubject("s2", 2, 10),
        semester: sem,
        versions: [],
        logs: [],
        today: "2026-01-05",
      }),
    );
    expect(belowUnrecoverable.status).toBe("below");
    expect(belowUnrecoverable.action.kind).toBe("unrecoverable");
  });

  it("aggregates overall attendance across multiple subjects", () => {
    const sem = makeSemester(75);
    const s1 = makeSubject("s1", 18, 20);
    const s2 = makeSubject("s2", 12, 20);
    const items = [s1, s2].map((subject) => ({
      subject,
      stats: computeSubjectStats({
        subject,
        semester: sem,
        versions: [],
        logs: [],
        today: "2026-01-05",
      }),
    }));
    const overall = summarizeOverall(items, 75);
    expect(overall.attended).toBe(30);
    expect(overall.conducted).toBe(40);
    expect(overall.pct).toBe(75);
    expect(overall.status).toBe("risk");
  });
});
