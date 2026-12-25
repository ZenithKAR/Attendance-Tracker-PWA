import { describe, expect, it } from "vitest";
import {
  SYNC_CONFLICT_KEY,
  SYNC_PUSH_ORDER,
  shouldApplyRemote,
} from "./syncService";

describe("syncService rules", () => {
  it("pushes tables in strict dependency order", () => {
    expect(SYNC_PUSH_ORDER).toEqual([
      "user_settings",
      "semesters",
      "subjects",
      "timetable_versions",
      "attendance_logs",
    ]);
  });

  it("uses required conflict keys per table", () => {
    expect(SYNC_CONFLICT_KEY.user_settings).toBe("user_id");
    expect(SYNC_CONFLICT_KEY.attendance_logs).toBe(
      "user_id,subject_id,date,slot_id",
    );
    expect(SYNC_CONFLICT_KEY.semesters).toBe("id");
    expect(SYNC_CONFLICT_KEY.subjects).toBe("id");
    expect(SYNC_CONFLICT_KEY.timetable_versions).toBe("id");
  });

  it("applies last-write-wins merge including soft deletes", () => {
    expect(shouldApplyRemote(undefined, { updated_at: "2026-01-01T00:00:00.000Z" })).toBe(
      true,
    );
    expect(
      shouldApplyRemote(
        { updated_at: "2026-01-01T00:00:00.000Z" },
        { updated_at: "2026-01-01T00:00:05.000Z" },
      ),
    ).toBe(true);
    expect(
      shouldApplyRemote(
        { updated_at: "2026-01-01T00:00:05.000Z" },
        { updated_at: "2026-01-01T00:00:05.000Z" },
      ),
    ).toBe(false);
    expect(
      shouldApplyRemote(
        { updated_at: "2026-01-01T00:00:10.000Z" },
        { updated_at: "2026-01-01T00:00:05.000Z" },
      ),
    ).toBe(false);
  });
});
