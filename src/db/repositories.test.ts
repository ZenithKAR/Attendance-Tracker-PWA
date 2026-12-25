import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "./schema";
import {
  attendanceRepo,
  reassignUserRecords,
  semesterRepo,
  settingsRepo,
  subjectRepo,
  timetableRepo,
} from "./repositories";
import { GUEST_USER_ID } from "../types/attendance";

beforeEach(async () => {
  await Promise.all([
    db.semesters.clear(),
    db.subjects.clear(),
    db.timetable_versions.clear(),
    db.attendance_logs.clear(),
    db.push_subscriptions.clear(),
    db.user_settings.clear(),
    db.sync_queue.clear(),
    db.meta.clear(),
  ]);
});

describe("Dexie repositories and sync_queue", () => {
  it("enqueues sync_queue items atomically on create, update, and soft delete", async () => {
    const sem = await semesterRepo.create("user-1", {
      name: "Fall 2026",
      start_date: "2026-08-01",
      end_date: "2026-12-15",
      target_pct: 75,
    });
    const sub = await subjectRepo.create("user-1", {
      semester_id: sem.id,
      name: "Algorithms",
      code: "cs301",
    });
    expect(sub.code).toBe("CS301");

    await subjectRepo.softDelete(sub.id);
    const active = await subjectRepo.listBySemester("user-1", sem.id);
    expect(active).toHaveLength(0);

    const rawDeleted = await db.subjects.get(sub.id);
    expect(rawDeleted?.deleted_at).not.toBeNull();

    const queue = await db.sync_queue.orderBy("created_at").toArray();
    expect(queue.map((q) => `${q.table}:${q.op}`).sort()).toEqual([
      "semesters:upsert",
      "subjects:delete",
      "subjects:upsert",
    ]);
  });

  it("upserts attendance_logs on natural key without creating duplicates", async () => {
    const log1 = await attendanceRepo.markClass({
      userId: "user-1",
      subjectId: "sub-1",
      date: "2026-09-01",
      slotId: "slot-1",
      slotIndex: 0,
      startTime: "09:00",
      status: "PRESENT",
    });

    const log2 = await attendanceRepo.markClass({
      userId: "user-1",
      subjectId: "sub-1",
      date: "2026-09-01",
      slotId: "slot-1",
      slotIndex: 0,
      startTime: "09:00",
      status: "ABSENT",
    });

    expect(log2.id).toBe(log1.id);
    expect(log2.status).toBe("ABSENT");
    const allLogs = await db.attendance_logs.toArray();
    expect(allLogs).toHaveLength(1);
  });

  it("creates a new timetable_version without touching old versions or logs", async () => {
    const sem = await semesterRepo.create("user-1", {
      name: "Sem 1",
      start_date: "2026-09-01",
      end_date: "2026-12-01",
    });
    const v1 = await timetableRepo.createVersion("user-1", sem.id, "2026-09-01", [
      {
        slot_id: "slot-a",
        day_of_week: 1,
        subject_id: "sub-1",
        start_time: "09:00",
        end_time: "10:00",
      },
    ]);
    await attendanceRepo.markClass({
      userId: "user-1",
      subjectId: "sub-1",
      date: "2026-09-07",
      slotId: "slot-a",
      slotIndex: 0,
      startTime: "09:00",
      status: "PRESENT",
    });
    const v2 = await timetableRepo.createVersion("user-1", sem.id, "2026-10-01", [
      {
        slot_id: "slot-b",
        day_of_week: 2,
        subject_id: "sub-1",
        start_time: "11:00",
        end_time: "12:00",
      },
    ]);

    expect(v2.id).not.toBe(v1.id);
    const v1Reloaded = await db.timetable_versions.get(v1.id);
    expect(v1Reloaded?.slots[0].slot_id).toBe("slot-a");
    const logs = await attendanceRepo.listByUser("user-1");
    expect(logs).toHaveLength(1);
    expect(logs[0].slot_id).toBe("slot-a");
  });

  it("reassigns local guest records to authenticated user and re-enqueues for sync", async () => {
    const sem = await semesterRepo.create(GUEST_USER_ID, {
      name: "Guest Sem",
      start_date: "2026-09-01",
      end_date: "2026-12-01",
    });
    const sub = await subjectRepo.create(GUEST_USER_ID, {
      semester_id: sem.id,
      name: "Physics",
      code: "PHY101",
    });
    await timetableRepo.createVersion(GUEST_USER_ID, sem.id, "2026-09-01", [
      {
        slot_id: "s1",
        day_of_week: 1,
        subject_id: sub.id,
        start_time: "09:00",
        end_time: "10:00",
      },
    ]);
    await attendanceRepo.markClass({
      userId: GUEST_USER_ID,
      subjectId: sub.id,
      date: "2026-09-07",
      slotId: "s1",
      slotIndex: 0,
      startTime: "09:00",
      status: "PRESENT",
    });
    await settingsRepo.ensure(GUEST_USER_ID);

    const moved = await reassignUserRecords(GUEST_USER_ID, "real-uuid-123");
    expect(moved).toBe(5);

    expect(await semesterRepo.list(GUEST_USER_ID)).toHaveLength(0);
    expect(await semesterRepo.list("real-uuid-123")).toHaveLength(1);
    expect(await subjectRepo.listAll("real-uuid-123")).toHaveLength(1);
    expect(await attendanceRepo.listByUser("real-uuid-123")).toHaveLength(1);
    expect(await settingsRepo.get("real-uuid-123")).toBeDefined();

    const queue = await db.sync_queue.toArray();
    expect(queue.every((q) => q.payload.user_id === "real-uuid-123")).toBe(true);
    expect(queue).toHaveLength(5);
  });
});
