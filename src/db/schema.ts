import Dexie, { type Table } from "dexie";
import type {
  AttendanceLog,
  MetaRecord,
  PushSubscriptionRecord,
  Semester,
  Subject,
  SyncQueueItem,
  TimetableVersion,
  UserSettings,
} from "../types/attendance";

export class AttendanceDB extends Dexie {
  semesters!: Table<Semester, string>;
  subjects!: Table<Subject, string>;
  timetable_versions!: Table<TimetableVersion, string>;
  attendance_logs!: Table<AttendanceLog, string>;
  push_subscriptions!: Table<PushSubscriptionRecord, string>;
  user_settings!: Table<UserSettings, string>;
  sync_queue!: Table<SyncQueueItem, string>;
  meta!: Table<MetaRecord, string>;

  constructor(name = "attendance_tracker_pwa") {
    super(name);
    this.version(1).stores({
      semesters: "id, user_id, updated_at, deleted_at",
      subjects: "id, user_id, semester_id, code, updated_at, deleted_at",
      timetable_versions: "id, user_id, semester_id, effective_from, updated_at, deleted_at",
      attendance_logs:
        "id, user_id, subject_id, date, slot_id, [user_id+subject_id+date+slot_id], updated_at, deleted_at",
      push_subscriptions: "id, user_id, &endpoint, updated_at",
      user_settings: "&user_id, updated_at",
      sync_queue: "id, table, record_id, created_at",
      meta: "&key",
    });
  }
}

export const db = new AttendanceDB();

export async function getMeta(key: string): Promise<string | null> {
  const row = await db.meta.get(key);
  return row ? row.value : null;
}

export async function setMeta(key: string, value: string): Promise<void> {
  await db.meta.put({ key, value });
}

export async function deleteMeta(key: string): Promise<void> {
  await db.meta.delete(key);
}
