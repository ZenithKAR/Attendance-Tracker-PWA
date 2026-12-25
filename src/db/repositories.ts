import { db } from "./schema";
import { addDays, getLocalTimezone, getTodayISO, nowTimestamp } from "../lib/dates";
import type {
  AttendanceLog,
  AttendanceStatus,
  ISODate,
  PushSubscriptionRecord,
  Semester,
  Subject,
  SyncPayload,
  SyncQueueItem,
  SyncTableName,
  TimeHHMM,
  TimetableSlot,
  TimetableVersion,
  UserSettings,
} from "../types/attendance";

export function newId(): string {
  return crypto.randomUUID();
}

type WriteListener = () => void;
let writeListener: WriteListener | null = null;

/** Registered by syncService so every local write triggers a debounced sync. */
export function setWriteListener(listener: WriteListener | null): void {
  writeListener = listener;
}

function notifyWrite(): void {
  if (writeListener) {
    writeListener();
  }
}

function makeQueueItem(
  table: SyncTableName,
  record_id: string,
  op: "upsert" | "delete",
  payload: SyncPayload,
): SyncQueueItem {
  return {
    id: newId(),
    table,
    record_id,
    op,
    payload,
    created_at: nowTimestamp(),
    attempts: 0,
  };
}

export const semesterRepo = {
  async list(userId: string): Promise<Semester[]> {
    const rows = await db.semesters.where("user_id").equals(userId).toArray();
    return rows
      .filter((r) => r.deleted_at === null)
      .sort((a, b) => (a.start_date > b.start_date ? -1 : 1));
  },

  async get(id: string): Promise<Semester | undefined> {
    return db.semesters.get(id);
  },

  async create(
    userId: string,
    input: {
      name: string;
      start_date: ISODate;
      end_date: ISODate;
      target_pct?: number;
      holidays?: ISODate[];
    },
  ): Promise<Semester> {
    const ts = nowTimestamp();
    const row: Semester = {
      id: newId(),
      user_id: userId,
      name: input.name.trim(),
      start_date: input.start_date,
      end_date: input.end_date,
      target_pct: Math.max(0, Math.min(100, Math.round(input.target_pct ?? 75))),
      holidays: Array.from(new Set(input.holidays ?? [])).sort(),
      created_at: ts,
      updated_at: ts,
      deleted_at: null,
    };
    await db.transaction("rw", [db.semesters, db.sync_queue], async () => {
      await db.semesters.put(row);
      await db.sync_queue.put(makeQueueItem("semesters", row.id, "upsert", row));
    });
    notifyWrite();
    return row;
  },

  async update(
    id: string,
    patch: Partial<Pick<Semester, "name" | "start_date" | "end_date" | "target_pct" | "holidays">>,
  ): Promise<Semester> {
    const updated = await db.transaction("rw", [db.semesters, db.sync_queue], async () => {
      const existing = await db.semesters.get(id);
      if (!existing) throw new Error(`Semester "${id}" not found.`);
      const next: Semester = {
        ...existing,
        ...patch,
        target_pct:
          patch.target_pct !== undefined
            ? Math.max(0, Math.min(100, Math.round(patch.target_pct)))
            : existing.target_pct,
        holidays:
          patch.holidays !== undefined
            ? Array.from(new Set(patch.holidays)).sort()
            : existing.holidays,
        updated_at: nowTimestamp(),
      };
      await db.semesters.put(next);
      await db.sync_queue.put(makeQueueItem("semesters", next.id, "upsert", next));
      return next;
    });
    notifyWrite();
    return updated;
  },

  async softDelete(id: string): Promise<void> {
    await db.transaction("rw", [db.semesters, db.sync_queue], async () => {
      const existing = await db.semesters.get(id);
      if (!existing) return;
      const ts = nowTimestamp();
      const next: Semester = { ...existing, deleted_at: ts, updated_at: ts };
      await db.semesters.put(next);
      await db.sync_queue.put(makeQueueItem("semesters", next.id, "delete", next));
    });
    notifyWrite();
  },

  /** Ensure the user has at least one active semester for immediate offline use. */
  async ensureDefault(userId: string): Promise<Semester> {
    const list = await semesterRepo.list(userId);
    if (list.length > 0) return list[0];
    const today = getTodayISO();
    return semesterRepo.create(userId, {
      name: "Current Semester",
      start_date: addDays(today, -30),
      end_date: addDays(today, 90),
      target_pct: 75,
      holidays: [],
    });
  },
};

export const subjectRepo = {
  async listBySemester(userId: string, semesterId: string): Promise<Subject[]> {
    const rows = await db.subjects.where("semester_id").equals(semesterId).toArray();
    return rows
      .filter((r) => r.user_id === userId && r.deleted_at === null)
      .sort((a, b) => a.code.localeCompare(b.code));
  },

  async listAll(userId: string): Promise<Subject[]> {
    const rows = await db.subjects.where("user_id").equals(userId).toArray();
    return rows
      .filter((r) => r.deleted_at === null)
      .sort((a, b) => a.code.localeCompare(b.code));
  },

  async create(
    userId: string,
    input: {
      semester_id: string;
      name: string;
      code: string;
      baseline_attended?: number;
      baseline_total?: number;
      baseline_date?: ISODate | null;
    },
  ): Promise<Subject> {
    const ts = nowTimestamp();
    const row: Subject = {
      id: newId(),
      user_id: userId,
      semester_id: input.semester_id,
      name: input.name.trim(),
      code: input.code.trim().toUpperCase(),
      baseline_attended: Math.max(0, Math.round(input.baseline_attended ?? 0)),
      baseline_total: Math.max(0, Math.round(input.baseline_total ?? 0)),
      baseline_date: input.baseline_date || null,
      created_at: ts,
      updated_at: ts,
      deleted_at: null,
    };
    await db.transaction("rw", [db.subjects, db.sync_queue], async () => {
      await db.subjects.put(row);
      await db.sync_queue.put(makeQueueItem("subjects", row.id, "upsert", row));
    });
    notifyWrite();
    return row;
  },

  async update(
    id: string,
    patch: Partial<
      Pick<Subject, "name" | "code" | "baseline_attended" | "baseline_total" | "baseline_date">
    >,
  ): Promise<Subject> {
    const updated = await db.transaction("rw", [db.subjects, db.sync_queue], async () => {
      const existing = await db.subjects.get(id);
      if (!existing) throw new Error(`Subject "${id}" not found.`);
      const next: Subject = {
        ...existing,
        ...patch,
        name: patch.name !== undefined ? patch.name.trim() : existing.name,
        code: patch.code !== undefined ? patch.code.trim().toUpperCase() : existing.code,
        baseline_attended:
          patch.baseline_attended !== undefined
            ? Math.max(0, Math.round(patch.baseline_attended))
            : existing.baseline_attended,
        baseline_total:
          patch.baseline_total !== undefined
            ? Math.max(0, Math.round(patch.baseline_total))
            : existing.baseline_total,
        updated_at: nowTimestamp(),
      };
      await db.subjects.put(next);
      await db.sync_queue.put(makeQueueItem("subjects", next.id, "upsert", next));
      return next;
    });
    notifyWrite();
    return updated;
  },

  async softDelete(id: string): Promise<void> {
    await db.transaction("rw", [db.subjects, db.sync_queue], async () => {
      const existing = await db.subjects.get(id);
      if (!existing) return;
      const ts = nowTimestamp();
      const next: Subject = { ...existing, deleted_at: ts, updated_at: ts };
      await db.subjects.put(next);
      await db.sync_queue.put(makeQueueItem("subjects", next.id, "delete", next));
    });
    notifyWrite();
  },
};

export const timetableRepo = {
  async listBySemester(userId: string, semesterId: string): Promise<TimetableVersion[]> {
    const rows = await db.timetable_versions
      .where("semester_id")
      .equals(semesterId)
      .toArray();
    return rows
      .filter((r) => r.user_id === userId && r.deleted_at === null)
      .sort((a, b) => {
        if (a.effective_from !== b.effective_from) {
          return a.effective_from > b.effective_from ? -1 : 1;
        }
        return a.updated_at > b.updated_at ? -1 : 1;
      });
  },

  /**
   * ALWAYS creates a new timetable_versions row. Old versions and attendance_logs
   * are never altered or deleted.
   */
  async createVersion(
    userId: string,
    semesterId: string,
    effectiveFrom: ISODate,
    slots: TimetableSlot[],
  ): Promise<TimetableVersion> {
    const ts = nowTimestamp();
    const row: TimetableVersion = {
      id: newId(),
      user_id: userId,
      semester_id: semesterId,
      effective_from: effectiveFrom,
      slots: slots.map((s) => ({ ...s })),
      created_at: ts,
      updated_at: ts,
      deleted_at: null,
    };
    await db.transaction("rw", [db.timetable_versions, db.sync_queue], async () => {
      await db.timetable_versions.put(row);
      await db.sync_queue.put(makeQueueItem("timetable_versions", row.id, "upsert", row));
    });
    notifyWrite();
    return row;
  },

  async softDeleteVersion(id: string): Promise<void> {
    await db.transaction("rw", [db.timetable_versions, db.sync_queue], async () => {
      const existing = await db.timetable_versions.get(id);
      if (!existing) return;
      const ts = nowTimestamp();
      const next: TimetableVersion = { ...existing, deleted_at: ts, updated_at: ts };
      await db.timetable_versions.put(next);
      await db.sync_queue.put(makeQueueItem("timetable_versions", next.id, "delete", next));
    });
    notifyWrite();
  },
};

export const attendanceRepo = {
  async listByUser(userId: string): Promise<AttendanceLog[]> {
    const rows = await db.attendance_logs.where("user_id").equals(userId).toArray();
    return rows.filter((r) => r.deleted_at === null);
  },

  async listByDate(userId: string, date: ISODate): Promise<AttendanceLog[]> {
    const rows = await db.attendance_logs.where("date").equals(date).toArray();
    return rows.filter((r) => r.user_id === userId && r.deleted_at === null);
  },

  /**
   * Upsert a log keyed by the natural unique constraint
   * `(user_id, subject_id, date, slot_id)` so editing a mark offline or
   * converging across phone + laptop never produces duplicate rows.
   */
  async markClass(input: {
    userId: string;
    subjectId: string;
    date: ISODate;
    slotId: string;
    slotIndex: number;
    startTime: TimeHHMM;
    status: AttendanceStatus;
  }): Promise<AttendanceLog> {
    const saved = await db.transaction("rw", [db.attendance_logs, db.sync_queue], async () => {
      const existing = await db.attendance_logs
        .where("[user_id+subject_id+date+slot_id]")
        .equals([input.userId, input.subjectId, input.date, input.slotId])
        .first();
      const ts = nowTimestamp();
      const row: AttendanceLog = existing
        ? {
            ...existing,
            slot_index: input.slotIndex,
            start_time: input.startTime,
            status: input.status,
            updated_at: ts,
            deleted_at: null,
          }
        : {
            id: newId(),
            user_id: input.userId,
            subject_id: input.subjectId,
            date: input.date,
            slot_id: input.slotId,
            slot_index: input.slotIndex,
            start_time: input.startTime,
            status: input.status,
            created_at: ts,
            updated_at: ts,
            deleted_at: null,
          };
      await db.attendance_logs.put(row);
      await db.sync_queue.put(makeQueueItem("attendance_logs", row.id, "upsert", row));
      return row;
    });
    notifyWrite();
    return saved;
  },

  async softDelete(id: string): Promise<void> {
    await db.transaction("rw", [db.attendance_logs, db.sync_queue], async () => {
      const existing = await db.attendance_logs.get(id);
      if (!existing) return;
      const ts = nowTimestamp();
      const next: AttendanceLog = { ...existing, deleted_at: ts, updated_at: ts };
      await db.attendance_logs.put(next);
      await db.sync_queue.put(makeQueueItem("attendance_logs", next.id, "delete", next));
    });
    notifyWrite();
  },
};

export const settingsRepo = {
  async get(userId: string): Promise<UserSettings | undefined> {
    return db.user_settings.get(userId);
  },

  async ensure(userId: string): Promise<UserSettings> {
    const existing = await db.user_settings.get(userId);
    if (existing) return existing;
    const ts = nowTimestamp();
    const row: UserSettings = {
      user_id: userId,
      notify_time: "16:30",
      timezone: getLocalTimezone(),
      last_notified_date: null,
      created_at: ts,
      updated_at: ts,
    };
    await db.transaction("rw", [db.user_settings, db.sync_queue], async () => {
      await db.user_settings.put(row);
      await db.sync_queue.put(makeQueueItem("user_settings", row.user_id, "upsert", row));
    });
    notifyWrite();
    return row;
  },

  async update(
    userId: string,
    patch: Partial<Pick<UserSettings, "notify_time" | "timezone" | "last_notified_date">>,
  ): Promise<UserSettings> {
    const saved = await db.transaction("rw", [db.user_settings, db.sync_queue], async () => {
      const existing = await db.user_settings.get(userId);
      const ts = nowTimestamp();
      const next: UserSettings = existing
        ? { ...existing, ...patch, updated_at: ts }
        : {
            user_id: userId,
            notify_time: patch.notify_time ?? "16:30",
            timezone: patch.timezone ?? getLocalTimezone(),
            last_notified_date: patch.last_notified_date ?? null,
            created_at: ts,
            updated_at: ts,
          };
      await db.user_settings.put(next);
      await db.sync_queue.put(makeQueueItem("user_settings", next.user_id, "upsert", next));
      return next;
    });
    notifyWrite();
    return saved;
  },
};

export const pushSubRepo = {
  async listForUser(userId: string): Promise<PushSubscriptionRecord[]> {
    return db.push_subscriptions.where("user_id").equals(userId).toArray();
  },

  async upsertLocal(
    userId: string,
    input: { endpoint: string; p256dh: string; auth: string; user_agent: string },
  ): Promise<PushSubscriptionRecord> {
    const existing = await db.push_subscriptions
      .where("endpoint")
      .equals(input.endpoint)
      .first();
    const ts = nowTimestamp();
    const row: PushSubscriptionRecord = existing
      ? {
          ...existing,
          user_id: userId,
          p256dh: input.p256dh,
          auth: input.auth,
          user_agent: input.user_agent,
          updated_at: ts,
        }
      : {
          id: newId(),
          user_id: userId,
          endpoint: input.endpoint,
          p256dh: input.p256dh,
          auth: input.auth,
          user_agent: input.user_agent,
          created_at: ts,
          updated_at: ts,
        };
    await db.push_subscriptions.put(row);
    return row;
  },

  async removeByEndpoint(endpoint: string): Promise<void> {
    await db.push_subscriptions.where("endpoint").equals(endpoint).delete();
  },
};

/**
 * Re-assign all local-only records belonging to `fromUserId` (typically `"guest"`)
 * to a real authenticated `toUserId`, and enqueue them so they push on the next sync.
 */
export async function reassignUserRecords(
  fromUserId: string,
  toUserId: string,
): Promise<number> {
  if (!fromUserId || !toUserId || fromUserId === toUserId) return 0;

  let reassigned = 0;
  const ts = nowTimestamp();

  await db.transaction(
    "rw",
    [
      db.user_settings,
      db.semesters,
      db.subjects,
      db.timetable_versions,
      db.attendance_logs,
      db.push_subscriptions,
      db.sync_queue,
    ],
    async () => {
      // Clear stale queue items belonging to guest
      const allQueued = await db.sync_queue.toArray();
      const guestQueueIds = allQueued
        .filter((item) => item.payload.user_id === fromUserId)
        .map((item) => item.id);
      if (guestQueueIds.length > 0) {
        await db.sync_queue.bulkDelete(guestQueueIds);
      }

      const guestSettings = await db.user_settings.get(fromUserId);
      if (guestSettings) {
        const existingReal = await db.user_settings.get(toUserId);
        if (!existingReal) {
          const moved: UserSettings = {
            ...guestSettings,
            user_id: toUserId,
            updated_at: ts,
          };
          await db.user_settings.put(moved);
          await db.sync_queue.put(makeQueueItem("user_settings", toUserId, "upsert", moved));
          reassigned += 1;
        }
        await db.user_settings.delete(fromUserId);
      }

      const semesters = await db.semesters.where("user_id").equals(fromUserId).toArray();
      for (const row of semesters) {
        const moved: Semester = { ...row, user_id: toUserId, updated_at: ts };
        await db.semesters.put(moved);
        await db.sync_queue.put(makeQueueItem("semesters", moved.id, "upsert", moved));
        reassigned += 1;
      }

      const subjects = await db.subjects.where("user_id").equals(fromUserId).toArray();
      for (const row of subjects) {
        const moved: Subject = { ...row, user_id: toUserId, updated_at: ts };
        await db.subjects.put(moved);
        await db.sync_queue.put(makeQueueItem("subjects", moved.id, "upsert", moved));
        reassigned += 1;
      }

      const versions = await db.timetable_versions
        .where("user_id")
        .equals(fromUserId)
        .toArray();
      for (const row of versions) {
        const moved: TimetableVersion = { ...row, user_id: toUserId, updated_at: ts };
        await db.timetable_versions.put(moved);
        await db.sync_queue.put(
          makeQueueItem("timetable_versions", moved.id, "upsert", moved),
        );
        reassigned += 1;
      }

      const logs = await db.attendance_logs.where("user_id").equals(fromUserId).toArray();
      for (const row of logs) {
        const moved: AttendanceLog = { ...row, user_id: toUserId, updated_at: ts };
        await db.attendance_logs.put(moved);
        await db.sync_queue.put(makeQueueItem("attendance_logs", moved.id, "upsert", moved));
        reassigned += 1;
      }

      const subs = await db.push_subscriptions.where("user_id").equals(fromUserId).toArray();
      for (const row of subs) {
        await db.push_subscriptions.put({ ...row, user_id: toUserId, updated_at: ts });
      }
    },
  );

  if (reassigned > 0) {
    notifyWrite();
  }
  return reassigned;
}
