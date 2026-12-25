import { useMemo, useState, type ChangeEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useSemester } from "../hooks/useSemester";
import { formatDayName, getTodayISO } from "../lib/dates";
import { suggestMerges, validateTimetableForCommit } from "../lib/timetableParser";
import { commitTimetablePreview, parseTimetableFile } from "../services/timetableService";
import type {
  DayOfWeek,
  ParsedSlot,
  ParsedSubject,
} from "../types/attendance";

export function TimetableImportPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { activeSemester } = useSemester();

  const [hasPreview, setHasPreview] = useState(false);
  const [effectiveFrom, setEffectiveFrom] = useState(getTodayISO());
  const [subjects, setSubjects] = useState<ParsedSubject[]>([]);
  const [slots, setSlots] = useState<ParsedSlot[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedMergeCodes, setSelectedMergeCodes] = useState<string[]>([]);

  const mergeSuggestions = useMemo(() => suggestMerges(subjects), [subjects]);
  const validationErrors = useMemo(
    () => (hasPreview ? validateTimetableForCommit(subjects, slots) : []),
    [hasPreview, subjects, slots],
  );

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const parsed = await parseTimetableFile(file, user);
      setSubjects(parsed.subjects);
      setSlots(parsed.slots);
      setWarnings(parsed.warnings);
      setSelectedMergeCodes([]);
      setHasPreview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to parse timetable file.");
      setHasPreview(false);
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  }

  function updateSubject(index: number, patch: Partial<ParsedSubject>) {
    const oldCode = subjects[index].code;
    const nextCode = patch.code !== undefined ? patch.code.toUpperCase() : oldCode;
    setSubjects((prev) =>
      prev.map((s, i) => (i === index ? { ...s, ...patch, code: nextCode } : s)),
    );
    if (patch.code !== undefined && nextCode !== oldCode) {
      setSlots((prev) =>
        prev.map((slot) =>
          slot.subject_code === oldCode ? { ...slot, subject_code: nextCode } : slot,
        ),
      );
    }
  }

  function deleteSubject(index: number) {
    const code = subjects[index].code;
    setSubjects((prev) => prev.filter((_, i) => i !== index));
    setSlots((prev) => prev.filter((s) => s.subject_code !== code));
    setSelectedMergeCodes((prev) => prev.filter((c) => c !== code));
  }

  function toggleMergeSelect(code: string) {
    setSelectedMergeCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code],
    );
  }

  function mergeCodes(codesToMerge: string[]) {
    const unique = Array.from(new Set(codesToMerge));
    if (unique.length < 2) return;
    const targetCode = unique[0];
    const removeSet = new Set(unique.slice(1));

    setSubjects((prev) => prev.filter((s) => !removeSet.has(s.code)));
    setSlots((prev) =>
      prev.map((slot) =>
        removeSet.has(slot.subject_code)
          ? { ...slot, subject_code: targetCode }
          : slot,
      ),
    );
    setSelectedMergeCodes([]);
  }

  function addSlot() {
    if (subjects.length === 0) return;
    setSlots((prev) => [
      ...prev,
      {
        day_of_week: 1,
        subject_code: subjects[0].code,
        start_time: "09:00",
        end_time: "10:00",
      },
    ]);
  }

  function addSubjectRow() {
    setSubjects((prev) => [...prev, { name: "New Subject", code: `SUB${prev.length + 1}` }]);
  }

  async function handleCommit() {
    if (!user || !activeSemester) return;
    setError(null);
    setBusy(true);
    try {
      await commitTimetablePreview(user.id, {
        semesterId: activeSemester.id,
        effectiveFrom,
        subjects,
        slots,
      });
      navigate("/timetable");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save timetable.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded border border-slate-200 bg-white p-4">
        <h2 className="text-lg font-semibold">Import Timetable</h2>
        <p className="mt-1 text-sm text-slate-600">
          Upload `.xlsx`, `.xls`, `.csv`, `.pdf`, `.png`, `.jpg`, or `.jpeg` (max 10 MB).
          Excel/CSV work offline. Nothing is saved until you review and click Confirm &amp; Save.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label className="inline-block cursor-pointer rounded bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800">
            Choose file
            <input
              type="file"
              accept=".xlsx,.xls,.csv,.pdf,.png,.jpg,.jpeg"
              onChange={(e) => void handleFileChange(e)}
              disabled={busy}
              className="sr-only"
            />
          </label>
          {busy && <span className="text-sm text-slate-600">Processing...</span>}
        </div>

        {error && (
          <p role="alert" className="mt-3 rounded bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        )}
      </section>

      {hasPreview && (
        <div className="space-y-6">
          {warnings.length > 0 && (
            <section className="rounded border border-amber-200 bg-amber-50 p-4">
              <h3 className="text-sm font-semibold text-amber-900">Warnings</h3>
              <ul className="mt-1 list-disc pl-5 text-xs text-amber-900">
                {warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </section>
          )}

          {mergeSuggestions.length > 0 && (
            <section className="rounded border border-sky-200 bg-sky-50 p-4">
              <h3 className="text-sm font-semibold text-sky-900">
                Suggested Lab / Theory Merges
              </h3>
              <ul className="mt-2 space-y-2">
                {mergeSuggestions.map((sg) => (
                  <li
                    key={sg.key}
                    className="flex flex-wrap items-center justify-between gap-2 rounded bg-white p-2 text-xs"
                  >
                    <span>
                      <strong>{sg.codes.join(" + ")}</strong> — {sg.reason}
                      {sg.highConfidence && (
                        <span className="ml-1 rounded bg-sky-100 px-1 py-0.5 text-[10px] text-sky-800">
                          High confidence
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => mergeCodes(sg.codes)}
                      className="rounded bg-sky-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-sky-600"
                    >
                      Merge into {sg.codes[0]}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="rounded border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Subjects ({subjects.length})</h3>
              <div className="flex gap-2">
                {selectedMergeCodes.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => mergeCodes(selectedMergeCodes)}
                    className="rounded bg-sky-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-sky-600"
                  >
                    Merge selected ({selectedMergeCodes.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={addSubjectRow}
                  className="rounded border border-slate-300 px-2.5 py-1 text-xs hover:bg-slate-100"
                >
                  + Add subject
                </button>
              </div>
            </div>

            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-600">
                    <th className="py-2 pr-2">Select</th>
                    <th className="py-2 pr-2">Code</th>
                    <th className="py-2 pr-2">Name</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {subjects.map((subj, idx) => (
                    <tr key={`${subj.code}-${idx}`} className="border-b border-slate-100">
                      <td className="py-1.5 pr-2">
                        <input
                          type="checkbox"
                          aria-label={`Select ${subj.code} for merge`}
                          checked={selectedMergeCodes.includes(subj.code)}
                          onChange={() => toggleMergeSelect(subj.code)}
                        />
                      </td>
                      <td className="py-1.5 pr-2">
                        <input
                          type="text"
                          aria-label={`Subject code ${idx + 1}`}
                          value={subj.code}
                          onChange={(e) => updateSubject(idx, { code: e.target.value })}
                          className="w-28 rounded border border-slate-300 px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="py-1.5 pr-2">
                        <input
                          type="text"
                          aria-label={`Subject name ${idx + 1}`}
                          value={subj.name}
                          onChange={(e) => updateSubject(idx, { name: e.target.value })}
                          className="w-full min-w-44 rounded border border-slate-300 px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="py-1.5 text-right">
                        <button
                          type="button"
                          onClick={() => deleteSubject(idx)}
                          className="text-xs text-red-700 underline"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Weekly Schedule ({slots.length} slots)</h3>
              <button
                type="button"
                onClick={addSlot}
                className="rounded border border-slate-300 px-2.5 py-1 text-xs hover:bg-slate-100"
              >
                + Add slot
              </button>
            </div>

            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-600">
                    <th className="py-2 pr-2">Day</th>
                    <th className="py-2 pr-2">Start</th>
                    <th className="py-2 pr-2">End</th>
                    <th className="py-2 pr-2">Subject</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {slots.map((slot, idx) => (
                    <tr key={idx} className="border-b border-slate-100">
                      <td className="py-1.5 pr-2">
                        <select
                          aria-label={`Slot ${idx + 1} day`}
                          value={slot.day_of_week}
                          onChange={(e) => {
                            const day = Number(e.target.value) as DayOfWeek;
                            setSlots((prev) =>
                              prev.map((s, i) => (i === idx ? { ...s, day_of_week: day } : s)),
                            );
                          }}
                          className="rounded border border-slate-300 px-2 py-1 text-xs"
                        >
                          {([0, 1, 2, 3, 4, 5, 6] as DayOfWeek[]).map((d) => (
                            <option key={d} value={d}>
                              {formatDayName(d, false)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-1.5 pr-2">
                        <input
                          type="time"
                          aria-label={`Slot ${idx + 1} start`}
                          value={slot.start_time}
                          onChange={(e) =>
                            setSlots((prev) =>
                              prev.map((s, i) =>
                                i === idx ? { ...s, start_time: e.target.value } : s,
                              ),
                            )
                          }
                          className="rounded border border-slate-300 px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="py-1.5 pr-2">
                        <input
                          type="time"
                          aria-label={`Slot ${idx + 1} end`}
                          value={slot.end_time}
                          onChange={(e) =>
                            setSlots((prev) =>
                              prev.map((s, i) =>
                                i === idx ? { ...s, end_time: e.target.value } : s,
                              ),
                            )
                          }
                          className="rounded border border-slate-300 px-2 py-1 text-xs"
                        />
                      </td>
                      <td className="py-1.5 pr-2">
                        <select
                          aria-label={`Slot ${idx + 1} subject`}
                          value={slot.subject_code}
                          onChange={(e) =>
                            setSlots((prev) =>
                              prev.map((s, i) =>
                                i === idx ? { ...s, subject_code: e.target.value } : s,
                              ),
                            )
                          }
                          className="rounded border border-slate-300 px-2 py-1 text-xs"
                        >
                          {subjects.map((subj) => (
                            <option key={subj.code} value={subj.code}>
                              {subj.name} ({subj.code})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-1.5 text-right">
                        <button
                          type="button"
                          onClick={() => setSlots((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-xs text-red-700 underline"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded border border-slate-200 bg-white p-4">
            {validationErrors.length > 0 && (
              <div role="alert" className="mb-3 rounded bg-red-50 p-3 text-xs text-red-700">
                <p className="font-semibold">Fix before saving:</p>
                <ul className="mt-1 list-disc pl-5">
                  {validationErrors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor="effective-from" className="text-sm font-medium">
                  Effective from
                </label>
                <input
                  id="effective-from"
                  type="date"
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                  className="rounded border border-slate-300 px-2.5 py-1.5 text-sm"
                />
              </div>

              <button
                type="button"
                disabled={busy || validationErrors.length > 0}
                onClick={() => void handleCommit()}
                className="rounded bg-emerald-700 px-5 py-2 text-sm font-medium text-white hover:bg-emerald-600 disabled:opacity-50"
              >
                Confirm &amp; Save
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
