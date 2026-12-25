import { newId, subjectRepo, timetableRepo } from "../db/repositories";
import { getSupabaseClient, isDemoMode } from "../lib/supabase";
import {
  parseTimetableBuffer,
  parseTimetableCSV,
  validateLlmTimetableOutput,
  validateTimetableForCommit,
  validateUploadFile,
} from "../lib/timetableParser";
import type {
  AuthUser,
  CommitTimetableInput,
  ISODate,
  ParsedTimetable,
  TimetableSlot,
  TimetableVersion,
} from "../types/attendance";

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Parse an uploaded timetable file into an editable preview.
 * NEVER writes to Dexie directly — the user must review and click Confirm & Save.
 */
export async function parseTimetableFile(
  file: File,
  user: AuthUser | null,
): Promise<ParsedTimetable> {
  const check = validateUploadFile(file);
  if (!check.ok) {
    throw new Error(check.error);
  }

  if (check.kind === "csv") {
    const text = await file.text();
    return parseTimetableCSV(text);
  }

  if (check.kind === "excel") {
    const buf = await file.arrayBuffer();
    return parseTimetableBuffer(buf, file.name);
  }

  // PDF or image -> cloud Edge Function
  if (isDemoMode) {
    throw new Error(
      "PDF/image extraction is unavailable in demo mode. You can still import Excel/CSV or add your timetable manually.",
    );
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    throw new Error(
      "PDF/image extraction needs an internet connection. You can still import Excel/CSV or add your timetable manually.",
    );
  }

  if (!user || user.isGuest || user.mode !== "supabase") {
    throw new Error(
      "Please sign in to use PDF/image extraction. Excel/CSV and manual entry remain available offline.",
    );
  }

  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Supabase is not configured for PDF/image extraction.");
  }

  const { data: sessionData } = await client.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    throw new Error("No active session found. Please sign in again.");
  }

  const buf = await file.arrayBuffer();
  const base64 = arrayBufferToBase64(buf);
  const mimeType =
    file.type ||
    (check.kind === "pdf"
      ? "application/pdf"
      : file.name.toLowerCase().endsWith(".png")
        ? "image/png"
        : "image/jpeg");

  const { data, error } = await client.functions.invoke("parse-timetable", {
    body: {
      fileName: file.name,
      mimeType,
      dataBase64: base64,
    },
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (error) {
    throw new Error(error.message || "Failed to extract timetable from PDF/image.");
  }

  return validateLlmTimetableOutput(data);
}

/**
 * Commit the user-reviewed timetable preview to Dexie:
 * - Reuses existing non-deleted subjects in the same semester by normalized code
 *   so historical logs and baselines are preserved.
 * - Creates a NEW `timetable_versions` row with `effective_from`.
 * - Never alters old versions or attendance logs.
 */
export async function commitTimetablePreview(
  userId: string,
  input: CommitTimetableInput,
): Promise<TimetableVersion> {
  const errors = validateTimetableForCommit(input.subjects, input.slots);
  if (errors.length > 0) {
    throw new Error(errors.join(" "));
  }

  const existingSubjects = await subjectRepo.listBySemester(userId, input.semesterId);
  const byCode = new Map<string, string>();
  for (const s of existingSubjects) {
    byCode.set(s.code.trim().toUpperCase(), s.id);
  }

  for (const subj of input.subjects) {
    const code = subj.code.trim().toUpperCase();
    if (!byCode.has(code)) {
      const created = await subjectRepo.create(userId, {
        semester_id: input.semesterId,
        name: subj.name.trim(),
        code,
      });
      byCode.set(code, created.id);
    }
  }

  const slots: TimetableSlot[] = input.slots.map((s) => {
    const subjectId = byCode.get(s.subject_code.trim().toUpperCase());
    if (!subjectId) {
      throw new Error(`Missing subject id for code "${s.subject_code}".`);
    }
    return {
      slot_id: newId(),
      day_of_week: s.day_of_week,
      subject_id: subjectId,
      start_time: s.start_time,
      end_time: s.end_time,
    };
  });

  return timetableRepo.createVersion(
    userId,
    input.semesterId,
    input.effectiveFrom,
    slots,
  );
}

/**
 * Manually renew/edit a timetable by creating a NEW version row.
 * Preserves existing `slot_id` values so historical attendance logs stay linked.
 */
export async function renewTimetableVersion(
  userId: string,
  semesterId: string,
  effectiveFrom: ISODate,
  slots: TimetableSlot[],
): Promise<TimetableVersion> {
  // Validate no overlaps on same day & start < end
  const byDay = new Map<number, TimetableSlot[]>();
  for (const slot of slots) {
    if (slot.start_time >= slot.end_time) {
      throw new Error(
        `Slot must end after it starts (${slot.start_time}–${slot.end_time}).`,
      );
    }
    const arr = byDay.get(slot.day_of_week) ?? [];
    arr.push(slot);
    byDay.set(slot.day_of_week, arr);
  }
  for (const [day, daySlots] of byDay.entries()) {
    const sorted = daySlots.slice().sort((a, b) => a.start_time.localeCompare(b.start_time));
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].start_time < sorted[i - 1].end_time) {
        throw new Error(
          `Overlapping slots on day ${day}: ${sorted[i - 1].start_time}–${sorted[i - 1].end_time} and ${sorted[i].start_time}–${sorted[i].end_time}.`,
        );
      }
    }
  }

  return timetableRepo.createVersion(userId, semesterId, effectiveFrom, slots);
}
