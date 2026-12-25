/**
 * Shared domain, database, sync, parser, and UI view-model types.
 *
 * This file is intentionally framework-agnostic so UI developers can build or
 * restyle `src/ui/` independently without touching business logic or storage.
 */

/** Calendar date formatted strictly as local ISO "YYYY-MM-DD" (never UTC-shifted). */
export type ISODate = string;

/** 24-hour clock time formatted as "HH:mm". */
export type TimeHHMM = string;

/** Full ISO-8601 timestamp (UTC) used strictly for audit/sync ordering (`created_at`, `updated_at`, `deleted_at`). */
export type ISOTimestamp = string;

/** Day of week matching JS `Date.prototype.getDay()`: 0 = Sunday .. 6 = Saturday. */
export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** Attendance outcome for a single scheduled class slot. */
export type AttendanceStatus = "PRESENT" | "ABSENT" | "CANCELLED";

/** Special local-only owner id used before the user signs in (or in offline first launch). */
export const GUEST_USER_ID = "guest";

/** Special owner id used when `VITE_DEMO_MODE=true`. */
export const DEMO_USER_ID = "00000000-0000-4000-8000-000000000001";

/** Base metadata columns shared by all synced entity tables (1-4). */
export interface SyncedEntityBase {
  id: string;
  user_id: string;
  created_at: ISOTimestamp;
  updated_at: ISOTimestamp;
  deleted_at: ISOTimestamp | null;
}

/** 1. Semester configuration, including target percentage and holiday overrides. */
export interface Semester extends SyncedEntityBase {
  name: string;
  start_date: ISODate;
  end_date: ISODate;
  /** Integer percentage target (0..100), default 75. */
  target_pct: number;
  /** Dates on which no classes are scheduled and no pending items appear. */
  holidays: ISODate[];
}

/**
 * 2. A course/subject belonging to a semester.
 * Rule: lab and theory of the same course are ONE subject; every scheduled slot
 * counts as exactly 1 class (equal weight).
 */
export interface Subject extends SyncedEntityBase {
  semester_id: string;
  name: string;
  code: string;
  baseline_attended: number;
  baseline_total: number;
  /** If set, only attendance_logs dated strictly AFTER this date are added to the baseline. */
  baseline_date: ISODate | null;
}

/** A single recurring weekly class slot inside a timetable version. */
export interface TimetableSlot {
  /** Stable UUID preserved across timetable edits so historical logs remain valid. */
  slot_id: string;
  day_of_week: DayOfWeek;
  subject_id: string;
  start_time: TimeHHMM;
  end_time: TimeHHMM;
}

/**
 * 3. Immutable versioned weekly timetable.
 * Edit / Renew / Re-upload ALWAYS creates a new row with an `effective_from` date.
 */
export interface TimetableVersion extends SyncedEntityBase {
  semester_id: string;
  effective_from: ISODate;
  slots: TimetableSlot[];
}

/**
 * 4. Attendance record for a single scheduled class slot.
 * Unique per `(user_id, subject_id, date, slot_id)`.
 */
export interface AttendanceLog extends SyncedEntityBase {
  subject_id: string;
  date: ISODate;
  slot_id: string;
  /** Informational 0-based position of the slot within that day when logged. */
  slot_index: number;
  start_time: TimeHHMM;
  status: AttendanceStatus;
}

/** 5. Device-local Web Push subscription (not pulled from other devices). */
export interface PushSubscriptionRecord {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent: string;
  created_at: ISOTimestamp;
  updated_at: ISOTimestamp;
}

/** 6. Per-user notification preferences. PK is `user_id`. */
export interface UserSettings {
  user_id: string;
  /** Between "16:00" and "17:00" (5-minute steps), default "16:30". */
  notify_time: TimeHHMM;
  /** IANA timezone name, e.g. "Asia/Kolkata". */
  timezone: string;
  last_notified_date: ISODate | null;
  created_at: ISOTimestamp;
  updated_at: ISOTimestamp;
}

/** Tables participating in bidirectional cloud sync (push order). */
export type SyncTableName =
  | "user_settings"
  | "semesters"
  | "subjects"
  | "timetable_versions"
  | "attendance_logs";

/** All entity payloads that can sit in the offline sync queue. */
export type SyncPayload =
  | UserSettings
  | Semester
  | Subject
  | TimetableVersion
  | AttendanceLog;

/** Outbox entry persisted in Dexie in the same transaction as the local write. */
export interface SyncQueueItem {
  id: string;
  table: SyncTableName;
  record_id: string;
  op: "upsert" | "delete";
  payload: SyncPayload;
  created_at: ISOTimestamp;
  attempts: number;
}

/** Generic key-value metadata row stored in Dexie (e.g. `last_pulled_at:*`, `last_user_id`). */
export interface MetaRecord {
  key: string;
  value: string;
}

/** Current state of the background sync service. */
export type SyncStatus = "idle" | "syncing" | "offline" | "error";

export interface SyncState {
  status: SyncStatus;
  pendingCount: number;
  lastSyncedAt: ISOTimestamp | null;
  lastError: string | null;
}

/** Inputs required by pure attendance math calculation. */
export interface ComputeSubjectStatsInput {
  subject: Subject;
  semester: Semester;
  versions: TimetableVersion[];
  logs: AttendanceLog[];
  /** Current local calendar date ("YYYY-MM-DD"). Passed explicitly for purity. */
  today: ISODate;
}

/** Calculated attendance metrics for a single subject. */
export interface SubjectStats {
  subjectId: string;
  /** Conducted classes: baseline_total + PRESENT/ABSENT logs after baseline_date. */
  conducted: number;
  /** Attended classes: baseline_attended + PRESENT logs after baseline_date. */
  attended: number;
  /** Cancelled classes (excluded from conducted/attended). */
  cancelled: number;
  /** Remaining scheduled classes from tomorrow through semester.end_date inclusive. */
  remaining: number;
  /** True when conducted === 0. */
  noData: boolean;
  /** Current attendance percentage (0..100). 0 when noData is true. */
  currentPct: number;
  /** Target integer percentage copied from semester.target_pct. */
  targetPct: number;
  /** True when A * 100 >= targetPct * T. */
  isSafe: boolean;
  /** Consecutive classes the student can safely miss while staying >= targetPct. 0 when below target. */
  safeBunks: number;
  /**
   * Consecutive classes to attend immediately to reach targetPct.
   * 0 when already safe; `Infinity` when targetPct === 100 and already below 100%.
   */
  recoveryClasses: number;
  /** True when targetPct === 100 and at least one class has already been missed. */
  notRecoverable: boolean;
  /** Total classes expected by semester end (`T + R`). */
  totalFinal: number;
  /** Minimum total attended classes required by semester end (`ceil(pct * (T + R) / 100)`). */
  requiredTotal: number;
  /** Additional classes needed from R to meet requiredTotal (`max(0, requiredTotal - A)`). */
  needed: number;
  /** True when `needed > remaining`. */
  shortEvenIfAllAttended: boolean;
  /** Best possible final percentage if every remaining class is attended. 0 when totalFinal === 0. */
  maxAchievablePct: number;
}

/** A scheduled class slot enriched with subject metadata and optional existing log. */
export interface ScheduledClassItem {
  date: ISODate;
  slot_id: string;
  slot_index: number;
  start_time: TimeHHMM;
  end_time: TimeHHMM;
  subject_id: string;
  subject_name: string;
  subject_code: string;
  log: AttendanceLog | null;
}

/** Extracted subject entry produced by Excel/CSV/LLM timetable parsing. */
export interface ParsedSubject {
  name: string;
  code: string;
}

/** Extracted weekly slot entry produced by Excel/CSV/LLM timetable parsing. */
export interface ParsedSlot {
  day_of_week: DayOfWeek;
  subject_code: string;
  start_time: TimeHHMM;
  end_time: TimeHHMM;
}

/** Unified output format for both offline Excel/CSV parsing and cloud PDF/image parsing. */
export interface ParsedTimetable {
  subjects: ParsedSubject[];
  slots: ParsedSlot[];
  warnings: string[];
}

/** Suggested merge group for lab/theory rows belonging to the same course. */
export interface MergeSuggestion {
  /** Normalized key used to group the subjects. */
  key: string;
  /** Subject codes belonging to this suggested group. */
  codes: string[];
  /** True when normalized codes match identically (safe to pre-select, still shown to user). */
  highConfidence: boolean;
  /** Human-readable reason shown in the preview table. */
  reason: string;
}

/** Current authentication identity used by the app. */
export type AuthMode = "demo" | "supabase" | "guest";

export interface AuthUser {
  id: string;
  email: string | null;
  mode: AuthMode;
  isGuest: boolean;
}

/** Minimal interface for the timetable commit action from the editable preview screen. */
export interface CommitTimetableInput {
  semesterId: string;
  effectiveFrom: ISODate;
  subjects: ParsedSubject[];
  slots: ParsedSlot[];
}
