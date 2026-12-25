import * as XLSX from "xlsx";
import { z } from "zod";
import type {
  DayOfWeek,
  MergeSuggestion,
  ParsedSlot,
  ParsedSubject,
  ParsedTimetable,
  TimeHHMM,
} from "../types/attendance";
import { isValidTimeHHMM, minutesToTime, timeToMinutes } from "./dates";

export const MAX_TIMETABLE_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export const SUPPORTED_EXCEL_EXTENSIONS = [".xlsx", ".xls"] as const;
export const SUPPORTED_CSV_EXTENSIONS = [".csv"] as const;
export const SUPPORTED_PDF_EXTENSIONS = [".pdf"] as const;
export const SUPPORTED_IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg"] as const;

export const SUPPORTED_EXTENSIONS = [
  ...SUPPORTED_EXCEL_EXTENSIONS,
  ...SUPPORTED_CSV_EXTENSIONS,
  ...SUPPORTED_PDF_EXTENSIONS,
  ...SUPPORTED_IMAGE_EXTENSIONS,
] as const;

export type TimetableFileKind = "excel" | "csv" | "pdf" | "image" | "unsupported";

export const timeHHMMSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Time must be in 24-hour HH:mm format");

export const parsedSubjectSchema = z.object({
  name: z.string().trim().min(1, "Subject name is required"),
  code: z.string().trim().min(1, "Subject code is required"),
});

export const parsedSlotSchema = z
  .object({
    day_of_week: z.number().int().min(0).max(6),
    subject_code: z.string().trim().min(1, "Subject code is required"),
    start_time: timeHHMMSchema,
    end_time: timeHHMMSchema,
  })
  .refine((s) => timeToMinutes(s.start_time) < timeToMinutes(s.end_time), {
    message: "Slot start_time must be before end_time",
    path: ["end_time"],
  });

/** Strict schema for validating LLM JSON responses before previewing. */
export const llmTimetableOutputSchema = z.object({
  subjects: z.array(parsedSubjectSchema).min(1, "No subjects found in timetable"),
  slots: z.array(parsedSlotSchema).min(1, "No class slots found in timetable"),
});

export const parsedTimetableSchema = z.object({
  subjects: z.array(parsedSubjectSchema),
  slots: z.array(parsedSlotSchema),
  warnings: z.array(z.string()),
});

export function detectFileKind(fileName: string): TimetableFileKind {
  const lower = fileName.trim().toLowerCase();
  const dot = lower.lastIndexOf(".");
  if (dot < 0) return "unsupported";
  const ext = lower.slice(dot);

  if ((SUPPORTED_EXCEL_EXTENSIONS as readonly string[]).includes(ext)) return "excel";
  if ((SUPPORTED_CSV_EXTENSIONS as readonly string[]).includes(ext)) return "csv";
  if ((SUPPORTED_PDF_EXTENSIONS as readonly string[]).includes(ext)) return "pdf";
  if ((SUPPORTED_IMAGE_EXTENSIONS as readonly string[]).includes(ext)) return "image";
  return "unsupported";
}

export function validateUploadFile(file: {
  name: string;
  size: number;
}): { ok: true; kind: Exclude<TimetableFileKind, "unsupported"> } | { ok: false; error: string } {
  const kind = detectFileKind(file.name);
  if (kind === "unsupported") {
    return {
      ok: false,
      error: `Unsupported file type for "${file.name}". Supported: ${SUPPORTED_EXTENSIONS.join(", ")}.`,
    };
  }
  if (file.size <= 0) {
    return { ok: false, error: "The selected file is empty." };
  }
  if (file.size > MAX_TIMETABLE_FILE_BYTES) {
    return {
      ok: false,
      error: `File exceeds the 10 MB limit (${(file.size / (1024 * 1024)).toFixed(1)} MB).`,
    };
  }
  return { ok: true, kind };
}

const DAY_LOOKUP: Record<string, DayOfWeek> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  weds: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

const SKIP_CELL_RE =
  /^(free|free\s*period|break|short\s*break|lunch|lunch\s*break|tea\s*break|recess|nil|none|n\/a|[-–—]+|\s*)$/i;

/** Recognize a day name cell (case-insensitive, tolerant of abbreviations and punctuation). */
export function parseDayName(raw: string): DayOfWeek | null {
  const cleaned = raw.trim().toLowerCase().replace(/[.:,]+$/g, "");
  if (!cleaned) return null;
  if (cleaned in DAY_LOOKUP) {
    return DAY_LOOKUP[cleaned];
  }
  // Handle e.g. "Mon (Day 1)" -> check first word
  const firstWord = cleaned.split(/[\s(/]+/)[0];
  if (firstWord && firstWord in DAY_LOOKUP) {
    return DAY_LOOKUP[firstWord];
  }
  return null;
}

interface ParsedTimeEndpoint {
  hours: number;
  minutes: number;
  hasMeridiem: boolean;
  meridiem: "am" | "pm" | null;
}

function parseSingleTime(raw: string): ParsedTimeEndpoint | null {
  const s = raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  const m = /^(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?$/i.exec(s);
  if (!m) return null;
  const hours = Number(m[1]);
  const minutes = m[2] ? Number(m[2]) : 0;
  if (Number.isNaN(hours) || Number.isNaN(minutes) || minutes < 0 || minutes > 59) {
    return null;
  }
  const merRaw = m[3]?.replace(/\./g, "").toLowerCase();
  const meridiem: "am" | "pm" | null =
    merRaw === "am" ? "am" : merRaw === "pm" ? "pm" : null;

  if (meridiem !== null && (hours < 1 || hours > 12)) return null;
  if (meridiem === null && (hours < 0 || hours > 23)) return null;

  return {
    hours,
    minutes,
    hasMeridiem: meridiem !== null,
    meridiem,
  };
}

function toMinutesWithMeridiem(ep: ParsedTimeEndpoint, forcePM: boolean): number {
  let h = ep.hours;
  if (ep.meridiem === "am") {
    if (h === 12) h = 0;
  } else if (ep.meridiem === "pm") {
    if (h < 12) h += 12;
  } else if (forcePM && h >= 1 && h <= 7) {
    h += 12;
  }
  return h * 60 + ep.minutes;
}

export interface ParsedTimeRange {
  start: TimeHHMM;
  end: TimeHHMM;
  guessedPM: boolean;
}

/**
 * Parse a time range header such as "9-10", "09:00 - 10:00",
 * "9.00 AM - 10.00 AM", "9:00–10:00" (en dash), or "1:00 to 2:00".
 *
 * When `prevEndMinutes` is provided and bare hours 1..7 would otherwise go
 * backwards in a college schedule sequence, guesses PM (13..19) and sets
 * `guessedPM = true`.
 */
export function parseTimeRange(
  raw: string,
  prevEndMinutes: number | null = null,
): ParsedTimeRange | null {
  const cleaned = raw
    .trim()
    .replace(/[–—−]/g, "-")
    .replace(/\s+to\s+/gi, "-")
    .replace(/\s+/g, " ");
  if (!cleaned) return null;

  const parts = cleaned.split("-").map((p) => p.trim());
  if (parts.length !== 2) return null;

  const startEp = parseSingleTime(parts[0]);
  const endEp = parseSingleTime(parts[1]);
  if (!startEp || !endEp) return null;

  // Inherit explicit meridiem across the pair when sensible (e.g., "9-10 AM" or "1-2 PM")
  if (!startEp.hasMeridiem && endEp.hasMeridiem) {
    if (
      endEp.meridiem === "pm" &&
      startEp.hours >= 1 &&
      startEp.hours <= endEp.hours &&
      startEp.hours < 12
    ) {
      startEp.meridiem = "pm";
      startEp.hasMeridiem = true;
    } else if (endEp.meridiem === "am" && startEp.hours <= endEp.hours) {
      startEp.meridiem = "am";
      startEp.hasMeridiem = true;
    }
  }

  let guessedPM = false;
  let startForcePM = false;
  let endForcePM = false;

  let startMin = toMinutesWithMeridiem(startEp, false);
  let endMin = toMinutesWithMeridiem(endEp, false);

  // Check if bare start hour 1..7 goes backwards relative to previous slot
  if (
    !startEp.hasMeridiem &&
    startEp.hours >= 1 &&
    startEp.hours <= 7 &&
    prevEndMinutes !== null &&
    startMin < prevEndMinutes
  ) {
    startForcePM = true;
    guessedPM = true;
    startMin = toMinutesWithMeridiem(startEp, true);
  }

  // Check if bare end hour 1..7 is <= startMin (e.g., "12-1" or "1:00-2:00" after shift)
  if (
    !endEp.hasMeridiem &&
    endEp.hours >= 1 &&
    endEp.hours <= 7 &&
    endMin <= startMin
  ) {
    endForcePM = true;
    guessedPM = true;
    endMin = toMinutesWithMeridiem(endEp, true);
  }

  // Handle "12:00-1:00" or "11:00-12:00" where end already > startMin
  if (startMin >= endMin) {
    return null;
  }

  // Suppress unused variable warnings cleanly while keeping intent explicit
  void startForcePM;
  void endForcePM;

  if (endMin > 24 * 60 - 1) return null;

  return {
    start: minutesToTime(startMin),
    end: minutesToTime(endMin),
    guessedPM,
  };
}

/** Generate a stable uppercase code from a subject name when no explicit code is present. */
export function generateCodeFromName(name: string): string {
  const cleaned = name
    .replace(/\((l|p|t|pr|th|tu)\)/gi, " ")
    .replace(/[^a-zA-Z0-9\s]+/g, " ")
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 0) return "SUBJ";
  if (words.length === 1) {
    return words[0].slice(0, 4).toUpperCase();
  }
  const initials = words.map((w) => w[0].toUpperCase()).join("");
  return initials.slice(0, 8);
}

function looksLikeCode(token: string): boolean {
  const t = token.trim();
  if (!t || t.length > 16) return false;
  if (/^(l|p|t|pr|th|tu|lab|theory|tut|tutorial|practical)$/i.test(t)) return false;
  // Contains no more than one hyphen/space and at least one alphanumeric char
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(t)) return false;
  // Either contains a digit (CS101, PHY-102) or is short all-caps (PHY, DSA, OS, DBMS)
  return /\d/.test(t) || (t === t.toUpperCase() && t.length >= 2 && t.length <= 8);
}

export interface ParsedCellSubject {
  name: string;
  code: string;
  generatedCode: boolean;
}

/**
 * Parse a timetable cell text into `{ name, code }`.
 * Supports: "Name (CODE)", "CODE - Name", "CODE", or just "Name".
 * Returns `null` for empty/Free/Break/Lunch/"-" cells.
 */
export function parseSubjectCell(raw: string): ParsedCellSubject | null {
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text || SKIP_CELL_RE.test(text)) {
    return null;
  }

  // Format 1: "Name (CODE)" — skip trailing markers like (L), (P), (T)
  const parenMatch = /^(.+?)\s*\(([^()]+)\)\s*$/.exec(text);
  if (parenMatch) {
    const inside = parenMatch[2].trim();
    const outside = parenMatch[1].trim();
    if (looksLikeCode(inside) && outside.length > 0) {
      return { name: outside, code: inside.toUpperCase(), generatedCode: false };
    }
  }

  // Format 2: "CODE - Name" (or en dash / em dash / colon)
  const dashMatch = /^([^–—\-:]+?)\s*[–—\-:]\s*(.+)$/.exec(text);
  if (dashMatch) {
    const left = dashMatch[1].trim();
    const right = dashMatch[2].trim();
    if (looksLikeCode(left) && right.length > 0) {
      return { name: right, code: left.toUpperCase(), generatedCode: false };
    }
    if (looksLikeCode(right) && left.length > 0) {
      return { name: left, code: right.toUpperCase(), generatedCode: false };
    }
  }

  // Format 3: bare code token (e.g., "PHY101", "CS201")
  if (looksLikeCode(text) && /\d/.test(text)) {
    return { name: text.toUpperCase(), code: text.toUpperCase(), generatedCode: false };
  }

  // Format 4: name only -> generate stable uppercase initials code
  return {
    name: text,
    code: generateCodeFromName(text),
    generatedCode: true,
  };
}

/** Normalize a subject name by removing lab/theory markers and extra punctuation. */
export function stripCourseMarkersFromName(name: string): string {
  let s = name.toLowerCase();
  // Remove bracketed markers like (P), (T), (L), (Lab), (Practical), (Theory), (Tutorial)
  s = s.replace(
    /\(\s*(p|t|l|pr|th|tu|lab|laboratory|practical|theory|tutorial|lect|lecture)\s*\)/gi,
    " ",
  );
  // Remove standalone course-type words
  s = s.replace(
    /\b(laboratory|practical|pract|lab|theory|tutorial|tut|lecture|lect)\b/gi,
    " ",
  );
  // Remove standalone trailing - L / - P / - T markers
  s = s.replace(/[-–—:]\s*(l|p|t|pr|th|tu)\s*$/gi, " ");
  // Collapse non-alphanumerics
  s = s.replace(/[^a-z0-9]+/g, " ").trim();
  return s;
}

/** Normalize a course code by stripping lab/theory suffixes (e.g., "PHY101L" -> "PHY101"). */
export function stripCourseMarkersFromCode(code: string): string {
  let s = code.trim().toUpperCase();
  // Remove parenthetical markers
  s = s.replace(/\((L|P|T|PR|TH|TU|LAB)\)$/i, "");
  // Remove explicit suffix separators: -L, -P, -T, -LAB, -PR, -TH, -TU
  s = s.replace(/[-_\s](LAB|PR|TH|TU|L|P|T)$/i, "");
  // Remove single trailing L/P/T/PR immediately after digits (e.g., PHY101L, CS202P)
  s = s.replace(/(\d)(LAB|PR|TH|TU|L|P|T)$/i, "$1");
  return s.replace(/[^A-Z0-9]+/g, "");
}

/**
 * Suggest merge groups for subjects that are likely lab/theory/tutorial parts
 * of the same course. Never auto-merges; the preview UI presents these for
 * user confirmation (high-confidence code matches may be pre-selected).
 */
export function suggestMerges(subjects: ParsedSubject[]): MergeSuggestion[] {
  if (subjects.length < 2) return [];

  const suggestions: MergeSuggestion[] = [];
  const usedInCodeGroup = new Set<string>();

  // Pass 1: group by normalized code (high confidence)
  const byCode = new Map<string, ParsedSubject[]>();
  for (const subj of subjects) {
    const key = stripCourseMarkersFromCode(subj.code);
    if (!key) continue;
    const list = byCode.get(key) ?? [];
    list.push(subj);
    byCode.set(key, list);
  }

  for (const [key, group] of byCode.entries()) {
    if (group.length >= 2) {
      const codes = group.map((s) => s.code);
      codes.forEach((c) => usedInCodeGroup.add(c));
      suggestions.push({
        key: `code:${key}`,
        codes,
        highConfidence: true,
        reason: `Same base course code "${key}" after removing lab/theory markers.`,
      });
    }
  }

  // Pass 2: group remaining (or ungrouped) subjects by normalized base name
  const byName = new Map<string, ParsedSubject[]>();
  for (const subj of subjects) {
    if (usedInCodeGroup.has(subj.code)) continue;
    const key = stripCourseMarkersFromName(subj.name);
    if (!key) continue;
    const list = byName.get(key) ?? [];
    list.push(subj);
    byName.set(key, list);
  }

  for (const [key, group] of byName.entries()) {
    if (group.length >= 2) {
      suggestions.push({
        key: `name:${key}`,
        codes: group.map((s) => s.code),
        highConfidence: false,
        reason: `Similar course name "${key}" after removing lab/theory markers.`,
      });
    }
  }

  return suggestions;
}

interface GridCell {
  text: string;
  /** Top-left row/col of merge if part of a merged range, else its own coords. */
  originR: number;
  originC: number;
  rowSpan: number;
  colSpan: number;
  isOrigin: boolean;
}

function sheetToGrid(sheet: XLSX.WorkSheet): GridCell[][] {
  const ref = sheet["!ref"];
  if (!ref) return [];
  const range = XLSX.utils.decode_range(ref);
  const rows = range.e.r - range.s.r + 1;
  const cols = range.e.c - range.s.c + 1;

  const grid: GridCell[][] = [];
  for (let r = 0; r < rows; r++) {
    const rowArr: GridCell[] = [];
    for (let c = 0; c < cols; c++) {
      const addr = XLSX.utils.encode_cell({ r: range.s.r + r, c: range.s.c + c });
      const cell = sheet[addr] as XLSX.CellObject | undefined;
      const text =
        cell === undefined
          ? ""
          : cell.w !== undefined && cell.w !== ""
            ? String(cell.w).trim()
            : cell.v !== undefined && cell.v !== null
              ? String(cell.v).trim()
              : "";
      rowArr.push({
        text,
        originR: r,
        originC: c,
        rowSpan: 1,
        colSpan: 1,
        isOrigin: true,
      });
    }
    grid.push(rowArr);
  }

  const merges = sheet["!merges"] ?? [];
  for (const merge of merges) {
    const startR = merge.s.r - range.s.r;
    const endR = merge.e.r - range.s.r;
    const startC = merge.s.c - range.s.c;
    const endC = merge.e.c - range.s.c;
    if (startR < 0 || startC < 0 || startR >= rows || startC >= cols) continue;
    const clampedEndR = Math.min(endR, rows - 1);
    const clampedEndC = Math.min(endC, cols - 1);
    const rowSpan = clampedEndR - startR + 1;
    const colSpan = clampedEndC - startC + 1;

    for (let r = startR; r <= clampedEndR; r++) {
      for (let c = startC; c <= clampedEndC; c++) {
        grid[r][c] = {
          text: grid[startR][startC].text,
          originR: startR,
          originC: startC,
          rowSpan,
          colSpan,
          isOrigin: r === startR && c === startC,
        };
      }
    }
  }

  return grid;
}

interface OrientationResult {
  score: number;
  dayCount: number;
  timeCount: number;
  subjects: ParsedSubject[];
  slots: ParsedSlot[];
  warnings: string[];
}

function registerSubject(
  map: Map<string, ParsedSubject>,
  parsed: ParsedCellSubject,
  warnings: string[],
  warnedGenerated: Set<string>,
): string {
  const existing = map.get(parsed.code);
  if (existing) {
    // Prefer a descriptive name over bare code if we encounter it later
    if (existing.name === existing.code && parsed.name !== parsed.code) {
      map.set(parsed.code, { code: parsed.code, name: parsed.name });
    }
    return parsed.code;
  }

  map.set(parsed.code, { code: parsed.code, name: parsed.name });
  if (parsed.generatedCode && !warnedGenerated.has(parsed.code)) {
    warnedGenerated.add(parsed.code);
    warnings.push(
      `Generated code "${parsed.code}" for "${parsed.name}" (no course code found).`,
    );
  }
  return parsed.code;
}

/** Orientation A: Days are rows (in a header column), time ranges are column headers (in a header row). */
function extractDaysAsRows(grid: GridCell[][]): OrientationResult {
  const rows = grid.length;
  const cols = rows > 0 ? grid[0].length : 0;

  let bestTimeRow = -1;
  let bestTimeCount = 0;
  for (let r = 0; r < rows; r++) {
    let count = 0;
    let prevEnd: number | null = null;
    for (let c = 0; c < cols; c++) {
      const tr = parseTimeRange(grid[r][c].text, prevEnd);
      if (tr) {
        count += 1;
        prevEnd = timeToMinutes(tr.end);
      }
    }
    if (count > bestTimeCount) {
      bestTimeCount = count;
      bestTimeRow = r;
    }
  }

  let bestDayCol = -1;
  let bestDayCount = 0;
  for (let c = 0; c < cols; c++) {
    let count = 0;
    for (let r = 0; r < rows; r++) {
      if (parseDayName(grid[r][c].text) !== null) count += 1;
    }
    if (count > bestDayCount) {
      bestDayCount = count;
      bestDayCol = c;
    }
  }

  if (bestTimeRow < 0 || bestDayCol < 0 || bestTimeCount === 0 || bestDayCount === 0) {
    return { score: 0, dayCount: bestDayCount, timeCount: bestTimeCount, subjects: [], slots: [], warnings: [] };
  }

  const warnings: string[] = [];
  const timeByCol = new Map<number, ParsedTimeRange>();
  let prevEnd: number | null = null;
  for (let c = 0; c < cols; c++) {
    if (c === bestDayCol) continue;
    const raw = grid[bestTimeRow][c].text;
    const tr = parseTimeRange(raw, prevEnd);
    if (tr) {
      timeByCol.set(c, tr);
      prevEnd = timeToMinutes(tr.end);
      if (tr.guessedPM) {
        warnings.push(`Interpreted "${raw}" as PM (${tr.start}-${tr.end}). Please verify.`);
      }
    }
  }

  const subjectMap = new Map<string, ParsedSubject>();
  const warnedGenerated = new Set<string>();
  const slots: ParsedSlot[] = [];

  for (let r = 0; r < rows; r++) {
    if (r === bestTimeRow) continue;
    const day = parseDayName(grid[r][bestDayCol].text);
    if (day === null) continue;

    for (let c = 0; c < cols; c++) {
      const startTimeRange = timeByCol.get(c);
      if (!startTimeRange) continue;
      const cell = grid[r][c];
      if (!cell.isOrigin) continue; // Covered by merged block origin

      const parsed = parseSubjectCell(cell.text);
      if (!parsed) continue;

      // Determine merged end column that maps to a recognized time slot
      const lastCol = Math.min(cols - 1, cell.originC + cell.colSpan - 1);
      let endTime = startTimeRange.end;
      for (let ec = lastCol; ec >= c; ec--) {
        const tr = timeByCol.get(ec);
        if (tr) {
          endTime = tr.end;
          break;
        }
      }

      const code = registerSubject(subjectMap, parsed, warnings, warnedGenerated);
      slots.push({
        day_of_week: day,
        subject_code: code,
        start_time: startTimeRange.start,
        end_time: endTime,
      });
    }
  }

  return {
    score: bestDayCount * 10 + bestTimeCount * 10 + slots.length,
    dayCount: bestDayCount,
    timeCount: bestTimeCount,
    subjects: Array.from(subjectMap.values()),
    slots,
    warnings,
  };
}

/** Orientation B: Days are column headers (in a header row), time ranges are row headers (in a header column). */
function extractDaysAsColumns(grid: GridCell[][]): OrientationResult {
  const rows = grid.length;
  const cols = rows > 0 ? grid[0].length : 0;

  let bestDayRow = -1;
  let bestDayCount = 0;
  for (let r = 0; r < rows; r++) {
    let count = 0;
    for (let c = 0; c < cols; c++) {
      if (parseDayName(grid[r][c].text) !== null) count += 1;
    }
    if (count > bestDayCount) {
      bestDayCount = count;
      bestDayRow = r;
    }
  }

  let bestTimeCol = -1;
  let bestTimeCount = 0;
  for (let c = 0; c < cols; c++) {
    let count = 0;
    let prevEnd: number | null = null;
    for (let r = 0; r < rows; r++) {
      const tr = parseTimeRange(grid[r][c].text, prevEnd);
      if (tr) {
        count += 1;
        prevEnd = timeToMinutes(tr.end);
      }
    }
    if (count > bestTimeCount) {
      bestTimeCount = count;
      bestTimeCol = c;
    }
  }

  if (bestDayRow < 0 || bestTimeCol < 0 || bestDayCount === 0 || bestTimeCount === 0) {
    return { score: 0, dayCount: bestDayCount, timeCount: bestTimeCount, subjects: [], slots: [], warnings: [] };
  }

  const warnings: string[] = [];
  const timeByRow = new Map<number, ParsedTimeRange>();
  let prevEnd: number | null = null;
  for (let r = 0; r < rows; r++) {
    if (r === bestDayRow) continue;
    const raw = grid[r][bestTimeCol].text;
    const tr = parseTimeRange(raw, prevEnd);
    if (tr) {
      timeByRow.set(r, tr);
      prevEnd = timeToMinutes(tr.end);
      if (tr.guessedPM) {
        warnings.push(`Interpreted "${raw}" as PM (${tr.start}-${tr.end}). Please verify.`);
      }
    }
  }

  const subjectMap = new Map<string, ParsedSubject>();
  const warnedGenerated = new Set<string>();
  const slots: ParsedSlot[] = [];

  for (let c = 0; c < cols; c++) {
    if (c === bestTimeCol) continue;
    const day = parseDayName(grid[bestDayRow][c].text);
    if (day === null) continue;

    for (let r = 0; r < rows; r++) {
      const startTimeRange = timeByRow.get(r);
      if (!startTimeRange) continue;
      const cell = grid[r][c];
      if (!cell.isOrigin) continue;

      const parsed = parseSubjectCell(cell.text);
      if (!parsed) continue;

      const lastRow = Math.min(rows - 1, cell.originR + cell.rowSpan - 1);
      let endTime = startTimeRange.end;
      for (let er = lastRow; er >= r; er--) {
        const tr = timeByRow.get(er);
        if (tr) {
          endTime = tr.end;
          break;
        }
      }

      const code = registerSubject(subjectMap, parsed, warnings, warnedGenerated);
      slots.push({
        day_of_week: day,
        subject_code: code,
        start_time: startTimeRange.start,
        end_time: endTime,
      });
    }
  }

  return {
    score: bestDayCount * 10 + bestTimeCount * 10 + slots.length,
    dayCount: bestDayCount,
    timeCount: bestTimeCount,
    subjects: Array.from(subjectMap.values()),
    slots,
    warnings,
  };
}

function sortSlots(slots: ParsedSlot[]): ParsedSlot[] {
  return slots.slice().sort((a, b) => {
    if (a.day_of_week !== b.day_of_week) return a.day_of_week - b.day_of_week;
    if (a.start_time !== b.start_time) return a.start_time < b.start_time ? -1 : 1;
    if (a.end_time !== b.end_time) return a.end_time < b.end_time ? -1 : 1;
    return a.subject_code.localeCompare(b.subject_code);
  });
}

/** Parse a SheetJS WorkBook (picks the sheet & orientation with the best schedule match). */
export function parseTimetableWorkbook(workbook: XLSX.WorkBook): ParsedTimetable {
  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error("The spreadsheet contains no sheets.");
  }

  let best: OrientationResult | null = null;
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const grid = sheetToGrid(sheet);
    if (grid.length === 0) continue;

    const asRows = extractDaysAsRows(grid);
    const asCols = extractDaysAsColumns(grid);
    const candidate = asRows.score >= asCols.score ? asRows : asCols;

    if (!best || candidate.score > best.score) {
      best = candidate;
    }
  }

  if (!best || best.slots.length === 0) {
    throw new Error(
      "Could not detect a timetable grid. Ensure one axis lists day names (Mon..Sun) and the other lists time ranges (e.g. 09:00-10:00).",
    );
  }

  return {
    subjects: best.subjects,
    slots: sortSlots(best.slots),
    warnings: best.warnings,
  };
}

/** Parse a CSV timetable string offline using SheetJS. */
export function parseTimetableCSV(csvText: string): ParsedTimetable {
  if (!csvText.trim()) {
    throw new Error("The CSV file is empty.");
  }
  const workbook = XLSX.read(csvText, {
    type: "string",
    cellDates: false,
    raw: false,
  });
  return parseTimetableWorkbook(workbook);
}

/** Parse an Excel (.xlsx / .xls) or CSV buffer offline using SheetJS. */
export function parseTimetableBuffer(
  data: ArrayBuffer | Uint8Array,
  fileName: string,
): ParsedTimetable {
  const kind = detectFileKind(fileName);
  if (kind !== "excel" && kind !== "csv") {
    throw new Error(`Unsupported local parser file type for "${fileName}".`);
  }

  try {
    const workbook = XLSX.read(data, {
      type: "array",
      cellDates: false,
      raw: false,
    });
    return parseTimetableWorkbook(workbook);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Could not detect")) {
      throw err;
    }
    throw new Error(
      `Failed to read "${fileName}". Ensure it is a valid ${kind.toUpperCase()} file.`,
    );
  }
}

/** Validate raw JSON returned by the cloud LLM parser using Zod. */
export function validateLlmTimetableOutput(raw: unknown): ParsedTimetable {
  const result = llmTimetableOutputSchema.safeParse(raw);
  if (!result.success) {
    const details = result.error.issues
      .map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid timetable output from AI parser: ${details}`);
  }

  const subjectMap = new Map<string, ParsedSubject>();
  const warnings: string[] = [];
  for (const subj of result.data.subjects) {
    const code = subj.code.trim().toUpperCase();
    if (!subjectMap.has(code)) {
      subjectMap.set(code, { code, name: subj.name.trim() });
    }
  }

  const slots: ParsedSlot[] = [];
  for (const slot of result.data.slots) {
    const code = slot.subject_code.trim().toUpperCase();
    if (!subjectMap.has(code)) {
      subjectMap.set(code, { code, name: code });
      warnings.push(`Slot referenced unknown subject code "${code}"; added it to the subject list.`);
    }
    slots.push({
      day_of_week: slot.day_of_week as DayOfWeek,
      subject_code: code,
      start_time: slot.start_time,
      end_time: slot.end_time,
    });
  }

  return {
    subjects: Array.from(subjectMap.values()),
    slots: sortSlots(slots),
    warnings,
  };
}

/**
 * Validate edited timetable slots before committing to Dexie:
 * - valid 24-hour HH:mm
 * - start_time < end_time
 * - no overlapping slots on the same day
 * - all referenced subject_code values exist
 */
export function validateTimetableForCommit(
  subjects: ParsedSubject[],
  slots: ParsedSlot[],
): string[] {
  const errors: string[] = [];
  if (subjects.length === 0) {
    errors.push("Add at least one subject before saving.");
  }

  const codes = new Set<string>();
  for (const s of subjects) {
    const code = s.code.trim().toUpperCase();
    if (!code) errors.push("Every subject must have a code.");
    if (!s.name.trim()) errors.push(`Subject "${code || "?"}" must have a name.`);
    if (code && codes.has(code)) {
      errors.push(`Duplicate subject code "${code}". Merge or rename duplicates first.`);
    }
    codes.add(code);
  }

  const byDay = new Map<DayOfWeek, ParsedSlot[]>();
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    if (!isValidTimeHHMM(slot.start_time) || !isValidTimeHHMM(slot.end_time)) {
      errors.push(`Slot #${i + 1} has an invalid time (use 24-hour HH:mm).`);
      continue;
    }
    const startMin = timeToMinutes(slot.start_time);
    const endMin = timeToMinutes(slot.end_time);
    if (startMin >= endMin) {
      errors.push(
        `Slot #${i + 1} (${slot.subject_code}) must end after it starts (${slot.start_time}–${slot.end_time}).`,
      );
      continue;
    }
    if (!codes.has(slot.subject_code.trim().toUpperCase())) {
      errors.push(`Slot #${i + 1} references missing subject code "${slot.subject_code}".`);
    }
    const arr = byDay.get(slot.day_of_week) ?? [];
    arr.push(slot);
    byDay.set(slot.day_of_week, arr);
  }

  for (const [day, daySlots] of byDay.entries()) {
    const sorted = daySlots
      .slice()
      .sort((a, b) => timeToMinutes(a.start_time) - timeToMinutes(b.start_time));
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const curr = sorted[i];
      if (timeToMinutes(curr.start_time) < timeToMinutes(prev.end_time)) {
        errors.push(
          `Overlapping slots on day ${day}: ${prev.subject_code} (${prev.start_time}–${prev.end_time}) overlaps with ${curr.subject_code} (${curr.start_time}–${curr.end_time}).`,
        );
      }
    }
  }

  return errors;
}
