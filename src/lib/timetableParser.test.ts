import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  parseSubjectCell,
  parseTimeRange,
  parseTimetableBuffer,
  parseTimetableCSV,
  parseTimetableWorkbook,
  suggestMerges,
  validateLlmTimetableOutput,
  validateTimetableForCommit,
} from "./timetableParser";

describe("timetableParser", () => {
  it("parses CSV with days as rows and times as columns", () => {
    const csv = [
      "Day,09:00-10:00,10:00-11:00,11:00-12:00",
      "Mon,Physics (PHY101),Free,MATH101 - Calculus",
      "Tue,Break,Physics (PHY101),-",
    ].join("\n");

    const parsed = parseTimetableCSV(csv);
    expect(parsed.subjects).toEqual(
      expect.arrayContaining([
        { code: "PHY101", name: "Physics" },
        { code: "MATH101", name: "Calculus" },
      ]),
    );
    expect(parsed.subjects).toHaveLength(2);
    expect(parsed.slots).toEqual([
      { day_of_week: 1, subject_code: "PHY101", start_time: "09:00", end_time: "10:00" },
      { day_of_week: 1, subject_code: "MATH101", start_time: "11:00", end_time: "12:00" },
      { day_of_week: 2, subject_code: "PHY101", start_time: "10:00", end_time: "11:00" },
    ]);
  });

  it("parses CSV with days as columns and times as rows", () => {
    const csv = [
      "Time,Monday,Tues,Thur",
      "9-10,DBMS,OS,Free",
      "10:00–11:00,Lunch,DBMS,OS",
    ].join("\n");

    const parsed = parseTimetableCSV(csv);
    expect(parsed.slots).toHaveLength(4);
    expect(parsed.slots).toEqual(
      expect.arrayContaining([
        { day_of_week: 1, subject_code: "DBMS", start_time: "09:00", end_time: "10:00" },
        { day_of_week: 2, subject_code: "OS", start_time: "09:00", end_time: "10:00" },
        { day_of_week: 2, subject_code: "DBMS", start_time: "10:00", end_time: "11:00" },
        { day_of_week: 4, subject_code: "OS", start_time: "10:00", end_time: "11:00" },
      ]),
    );
  });

  it("parses various time formats including en dash and bare afternoon hours", () => {
    expect(parseTimeRange("9-10")).toEqual({ start: "09:00", end: "10:00", guessedPM: false });
    expect(parseTimeRange("09:00-10:00")).toEqual({ start: "09:00", end: "10:00", guessedPM: false });
    expect(parseTimeRange("9.00 AM - 10.00 AM")).toEqual({
      start: "09:00",
      end: "10:00",
      guessedPM: false,
    });
    expect(parseTimeRange("9:00–10:00")).toEqual({ start: "09:00", end: "10:00", guessedPM: false });
    // After 12:00, bare 1-2 is interpreted as 13:00-14:00 with warning flag
    expect(parseTimeRange("1-2", 12 * 60)).toEqual({
      start: "13:00",
      end: "14:00",
      guessedPM: true,
    });
  });

  it("honors merged cells as a single multi-period lab slot", () => {
    const aoa = [
      ["Day", "09:00-10:00", "10:00-11:00", "11:00-12:00"],
      ["Mon", "Physics Lab (PHY101L)", "", "Calculus (MATH101)"],
      ["Wed", "Calculus (MATH101)", "Free", "Break"],
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    // Merge B2:C2 (Mon 09:00-11:00 lab block)
    ws["!merges"] = [{ s: { r: 1, c: 1 }, e: { r: 1, c: 2 } }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "TT");

    const parsed = parseTimetableWorkbook(wb);
    const labSlots = parsed.slots.filter((s) => s.subject_code === "PHY101L");
    expect(labSlots).toHaveLength(1);
    expect(labSlots[0]).toEqual({
      day_of_week: 1,
      subject_code: "PHY101L",
      start_time: "09:00",
      end_time: "11:00",
    });
  });

  it("parses merged cell in days-as-columns orientation too", () => {
    const aoa = [
      ["Time", "Monday", "Tuesday"],
      ["09:00-10:00", "CS101 Lab", "MATH101"],
      ["10:00-11:00", "", "Free"],
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    // Merge B2:B3 (Mon 09:00-11:00)
    ws["!merges"] = [{ s: { r: 1, c: 1 }, e: { r: 2, c: 1 } }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "TT");

    const parsed = parseTimetableWorkbook(wb);
    expect(parsed.slots).toHaveLength(2);
    expect(parsed.slots[0].start_time).toBe("09:00");
    expect(parsed.slots[0].end_time).toBe("11:00");
  });

  it("skips empty, Free, Break, Lunch, and '-' cells", () => {
    expect(parseSubjectCell("")).toBeNull();
    expect(parseSubjectCell("Free")).toBeNull();
    expect(parseSubjectCell("Break")).toBeNull();
    expect(parseSubjectCell("Lunch")).toBeNull();
    expect(parseSubjectCell("-")).toBeNull();
  });

  it("parses 'Name (CODE)' and 'CODE - Name' and deduplicates codes", () => {
    expect(parseSubjectCell("Data Structures (CS201)")).toEqual({
      name: "Data Structures",
      code: "CS201",
      generatedCode: false,
    });
    expect(parseSubjectCell("CS201 - Data Structures")).toEqual({
      name: "Data Structures",
      code: "CS201",
      generatedCode: false,
    });
    expect(parseSubjectCell("Operating Systems")?.generatedCode).toBe(true);

    const csv = [
      "Day,09:00-10:00,10:00-11:00",
      "Mon,CS201 - Data Structures,Data Structures (CS201)",
    ].join("\n");
    const parsed = parseTimetableCSV(csv);
    expect(parsed.subjects).toHaveLength(1);
    expect(parsed.subjects[0].code).toBe("CS201");
    expect(parsed.slots).toHaveLength(2);
  });

  it("suggests merges for lab + theory rows without grouping unrelated subjects", () => {
    const byName = suggestMerges([
      { code: "PHY", name: "Physics" },
      { code: "PL", name: "Physics Lab" },
      { code: "CHEM", name: "Chemistry" },
    ]);
    expect(byName).toHaveLength(1);
    expect(byName[0].codes).toEqual(["PHY", "PL"]);
    expect(byName[0].highConfidence).toBe(false);

    const byCode = suggestMerges([
      { code: "PHY101", name: "Physics" },
      { code: "PHY101L", name: "Physics Practical" },
      { code: "MATH101", name: "Calculus" },
    ]);
    expect(byCode).toHaveLength(1);
    expect(byCode[0].codes).toEqual(["PHY101", "PHY101L"]);
    expect(byCode[0].highConfidence).toBe(true);
  });

  it("rejects invalid files with clear error messages", () => {
    expect(() => parseTimetableCSV("")).toThrow(/empty/i);
    expect(() => parseTimetableCSV("foo,bar\nbaz,qux")).toThrow(/timetable grid/i);
    expect(() => parseTimetableBuffer(new Uint8Array([1, 2, 3]), "notes.txt")).toThrow(
      /Unsupported/i,
    );
  });

  it("validates LLM output with Zod and rejects malformed payloads", () => {
    const good = validateLlmTimetableOutput({
      subjects: [{ name: "Physics", code: "PHY101" }],
      slots: [
        { day_of_week: 1, subject_code: "PHY101", start_time: "09:00", end_time: "10:00" },
      ],
    });
    expect(good.subjects).toHaveLength(1);
    expect(good.slots).toHaveLength(1);

    // Invalid day_of_week
    expect(() =>
      validateLlmTimetableOutput({
        subjects: [{ name: "Physics", code: "PHY101" }],
        slots: [
          { day_of_week: 8, subject_code: "PHY101", start_time: "09:00", end_time: "10:00" },
        ],
      }),
    ).toThrow(/Invalid timetable output/i);

    // start >= end
    expect(() =>
      validateLlmTimetableOutput({
        subjects: [{ name: "Physics", code: "PHY101" }],
        slots: [
          { day_of_week: 1, subject_code: "PHY101", start_time: "11:00", end_time: "10:00" },
        ],
      }),
    ).toThrow(/Invalid timetable output/i);

    // Missing subjects
    expect(() =>
      validateLlmTimetableOutput({
        subjects: [],
        slots: [],
      }),
    ).toThrow(/Invalid timetable output/i);
  });

  it("validates overlapping slots and missing subjects before commit", () => {
    const errors = validateTimetableForCommit(
      [{ code: "PHY101", name: "Physics" }],
      [
        { day_of_week: 1, subject_code: "PHY101", start_time: "09:00", end_time: "10:30" },
        { day_of_week: 1, subject_code: "PHY101", start_time: "10:00", end_time: "11:00" },
      ],
    );
    expect(errors.some((e) => /Overlapping/i.test(e))).toBe(true);
  });
});
