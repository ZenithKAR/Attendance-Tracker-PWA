import type { DayOfWeek, ISODate, ISOTimestamp, TimeHHMM } from "../types/attendance";

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Format a local Date object as "YYYY-MM-DD" without calling toISOString(). */
export function toLocalISODate(date: Date): ISODate {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Today's local calendar date as "YYYY-MM-DD". */
export function getTodayISO(now: Date = new Date()): ISODate {
  return toLocalISODate(now);
}

/** Current local wall-clock time as "HH:mm". */
export function getCurrentTimeHHMM(now: Date = new Date()): TimeHHMM {
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
}

/** Validate a "YYYY-MM-DD" calendar date string (including real calendar rollover). */
export function isValidISODate(value: string): value is ISODate {
  const match = ISO_DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

/** Parse a validated "YYYY-MM-DD" string into numeric components. */
export function parseISODate(iso: ISODate): { year: number; month: number; day: number } {
  const match = ISO_DATE_RE.exec(iso);
  if (!match) {
    throw new Error(`Invalid ISO date: "${iso}"`);
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

/**
 * Day of week (0 = Sunday .. 6 = Saturday) for a calendar date "YYYY-MM-DD".
 * Uses Date.UTC purely on the calendar Y-M-D triple so it is completely immune
 * to the host machine's local timezone and DST transitions.
 */
export function getDayOfWeek(iso: ISODate): DayOfWeek {
  const { year, month, day } = parseISODate(iso);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay() as DayOfWeek;
}

/**
 * Add (or subtract) calendar days to a "YYYY-MM-DD" date string without UTC shifting
 * or DST 23h/25h bugs.
 */
export function addDays(iso: ISODate, days: number): ISODate {
  const { year, month, day } = parseISODate(iso);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/** Compare two ISO dates lexicographically. Returns <0, 0, or >0. */
export function compareISODate(a: ISODate, b: ISODate): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** Return every calendar date in [start, end] inclusive. Empty if start > end. */
export function eachDateInclusive(start: ISODate, end: ISODate): ISODate[] {
  if (start > end) return [];
  const dates: ISODate[] = [];
  let cursor = start;
  while (cursor <= end) {
    dates.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return dates;
}

/** Validate a 24-hour "HH:mm" time string. */
export function isValidTimeHHMM(value: string): value is TimeHHMM {
  return TIME_HHMM_RE.test(value);
}

/** Convert "HH:mm" into total minutes since midnight. */
export function timeToMinutes(time: TimeHHMM): number {
  const match = TIME_HHMM_RE.exec(time);
  if (!match) {
    throw new Error(`Invalid HH:mm time: "${time}"`);
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Convert minutes since midnight (0..1439) to "HH:mm". */
export function minutesToTime(minutes: number): TimeHHMM {
  const clamped = Math.max(0, Math.min(1439, Math.round(minutes)));
  return `${pad2(Math.floor(clamped / 60))}:${pad2(clamped % 60)}`;
}

/** Return current UTC timestamp string strictly for `created_at` / `updated_at` audit columns. */
export function nowTimestamp(): ISOTimestamp {
  return new Date().toISOString();
}

/** Detect the browser's IANA timezone, falling back to "UTC". */
export function getLocalTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** Format an instant as "YYYY-MM-DD" in a specific IANA timezone. */
export function formatISODateInTimezone(date: Date, timezone: string): ISODate {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;
  if (!year || !month || !day) {
    return toLocalISODate(date);
  }
  return `${year}-${month}-${day}`;
}

export const DAY_NAMES_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export const DAY_NAMES_FULL = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

/** Human-readable day label for 0..6. */
export function formatDayName(day: DayOfWeek, short = true): string {
  return short ? DAY_NAMES_SHORT[day] : DAY_NAMES_FULL[day];
}

/** Check if a notification time lies within the allowed 16:00..17:00 window (inclusive). */
export function isValidNotifyTime(time: string): boolean {
  if (!isValidTimeHHMM(time)) return false;
  const mins = timeToMinutes(time);
  return mins >= 16 * 60 && mins <= 17 * 60;
}

/** Allowed notification time options in 5-minute increments from 16:00 to 17:00. */
export function getNotifyTimeOptions(): TimeHHMM[] {
  const options: TimeHHMM[] = [];
  for (let m = 16 * 60; m <= 17 * 60; m += 5) {
    options.push(minutesToTime(m));
  }
  return options;
}
