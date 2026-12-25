import { useMemo, useState, type ChangeEvent, type DragEvent } from "react";
import { Merge, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { newId } from "../db/repositories";
import { useAppUI } from "../hooks/useAppUI";
import { useAuth } from "../hooks/useAuth";
import { useSemester } from "../hooks/useSemester";
import { useSubjects } from "../hooks/useSubjects";
import { useTimetable } from "../hooks/useTimetable";
import { DAY_NAMES_SHORT, formatDayName, getTodayISO } from "../lib/dates";
import { suggestMerges, validateTimetableForCommit } from "../lib/timetableParser";
import { commitTimetablePreview, parseTimetableFile } from "../services/timetableService";
import type { DayOfWeek, ParsedSlot, ParsedSubject, TimetableSlot } from "../types/attendance";
import { Empty, Head } from "./components";

type EditorMode =
  | { kind: "none" }
  | {
      kind: "import";
      subjects: ParsedSubject[];
      slots: ParsedSlot[];
      warnings: string[];
      effectiveFrom: string;
      selectedMergeCodes: string[];
    }
  | {
      kind: "renew";
      slots: TimetableSlot[];
      effectiveFrom: string;
    };

export function TimetablePage() {
  const { user } = useAuth();
  const { activeSemester } = useSemester();
  const { subjects: enrolledSubjects } = useSubjects();
  const { versions, activeVersion, renew, deleteVersion } = useTimetable();
  const { toast } = useAppUI();

  const [mode, setMode] = useState<EditorMode>({ kind: "none" });
  const [busyFile, setBusyFile] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);

  const today = getTodayISO();
  const subjectMap = useMemo(
    () => new Map(enrolledSubjects.map((s) => [s.id, s])),
    [enrolledSubjects],
  );

  const upcomingVersions = useMemo(
    () => versions.filter((v) => v.effective_from > today),
    [versions, today],
  );

  async function handleFile(file?: File) {
    if (!file) return;
    setError(null);
    setBusyFile(file.name);
    try {
      const parsed = await parseTimetableFile(file, user);
      setMode({
        kind: "import",
        subjects: parsed.subjects,
        slots: parsed.slots,
        warnings: parsed.warnings,
        effectiveFrom: today,
        selectedMergeCodes: [],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to parse timetable file.");
    } finally {
      setBusyFile("");
    }
  }

  function onFileInput(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    void handleFile(file);
  }

  function onDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDrag(false);
    void handleFile(e.dataTransfer.files[0]);
  }

  function startRenewOrManual() {
    setError(null);
    if (enrolledSubjects.length > 0) {
      setMode({
        kind: "renew",
        effectiveFrom: today,
        slots: activeVersion
          ? activeVersion.slots.map((s) => ({ ...s }))
          : [
              {
                slot_id: newId(),
                day_of_week: 1,
                subject_id: enrolledSubjects[0].id,
                start_time: "09:00",
                end_time: "10:00",
              },
            ],
      });
    } else {
      setMode({
        kind: "import",
        effectiveFrom: today,
        subjects: [{ code: "SUB101", name: "Subject 1" }],
        slots: [
          {
            day_of_week: 1,
            subject_code: "SUB101",
            start_time: "09:00",
            end_time: "10:00",
          },
        ],
        warnings: [],
        selectedMergeCodes: [],
      });
    }
  }

  // Import / Hand-entry mode
  if (mode.kind === "import") {
    const mergeSuggestions = suggestMerges(mode.subjects);
    const validationErrors = validateTimetableForCommit(mode.subjects, mode.slots);

    const updateSubject = (index: number, patch: Partial<ParsedSubject>) => {
      const oldCode = mode.subjects[index].code;
      const nextCode = patch.code !== undefined ? patch.code.toUpperCase() : oldCode;
      const nextSubjects = mode.subjects.map((s, i) =>
        i === index ? { ...s, ...patch, code: nextCode } : s,
      );
      const nextSlots =
        patch.code !== undefined && nextCode !== oldCode
          ? mode.slots.map((slot) =>
              slot.subject_code === oldCode ? { ...slot, subject_code: nextCode } : slot,
            )
          : mode.slots;
      setMode({ ...mode, subjects: nextSubjects, slots: nextSlots });
    };

    const deleteSubject = (index: number) => {
      const code = mode.subjects[index].code;
      setMode({
        ...mode,
        subjects: mode.subjects.filter((_, i) => i !== index),
        slots: mode.slots.filter((s) => s.subject_code !== code),
        selectedMergeCodes: mode.selectedMergeCodes.filter((c) => c !== code),
      });
    };

    const toggleMerge = (code: string) => {
      setMode({
        ...mode,
        selectedMergeCodes: mode.selectedMergeCodes.includes(code)
          ? mode.selectedMergeCodes.filter((c) => c !== code)
          : [...mode.selectedMergeCodes, code],
      });
    };

    const mergeCodes = (codesToMerge: string[]) => {
      const unique = Array.from(new Set(codesToMerge));
      if (unique.length < 2) return;
      const targetCode = unique[0];
      const keepSubj = mode.subjects.find((s) => s.code === targetCode);
      const removeSet = new Set(unique.slice(1));
      setMode({
        ...mode,
        subjects: mode.subjects.filter((s) => !removeSet.has(s.code)),
        slots: mode.slots.map((slot) =>
          removeSet.has(slot.subject_code) ? { ...slot, subject_code: targetCode } : slot,
        ),
        selectedMergeCodes: [],
      });
      toast(`Merged into ${keepSubj?.name ?? targetCode}`);
    };

    const commitImport = async () => {
      if (!user || !activeSemester) return;
      setError(null);
      setSaving(true);
      try {
        await commitTimetablePreview(user.id, {
          semesterId: activeSemester.id,
          effectiveFrom: mode.effectiveFrom,
          subjects: mode.subjects,
          slots: mode.slots,
        });
        toast(
          mode.effectiveFrom > today
            ? `Scheduled from ${mode.effectiveFrom}`
            : "Timetable saved and active",
        );
        setMode({ kind: "none" });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to save timetable.");
      } finally {
        setSaving(false);
      }
    };

    return (
      <>
        <Head
          title="Review before saving"
          sub="Nothing changes until you press Confirm & Save."
        />

        {mode.warnings.length > 0 && (
          <div className="mb-3 rounded-lg bg-info-bg p-3 text-sm text-info">
            <p className="font-semibold">Notes from parsing</p>
            <ul className="mt-1 list-disc pl-5 text-xs">
              {mode.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        )}

        {(mergeSuggestions.length > 0 || mode.subjects.length > 1) && (
          <fieldset className="card mb-4 p-4">
            <legend className="px-1 font-semibold">Merge theory and lab</legend>
            <p className="mb-2 text-sm text-muted">
              Tick the primary subject code first, then its lab/tutorial code to combine them.
            </p>
            {mergeSuggestions.length > 0 && (
              <div className="mb-3 grid gap-2">
                {mergeSuggestions.map((sg) => (
                  <div
                    key={sg.key}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-sunken p-2.5 text-xs"
                  >
                    <span>
                      <strong>{sg.codes.join(" + ")}</strong> — {sg.reason}
                    </span>
                    <button
                      type="button"
                      className="btn !min-h-9 !px-3 text-xs"
                      onClick={() => mergeCodes(sg.codes)}
                    >
                      <Merge size={14} aria-hidden />
                      Merge into {sg.codes[0]}
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {mode.subjects.map((s) => (
                <label key={s.code} className="btn !min-h-10 text-xs">
                  <input
                    type="checkbox"
                    checked={mode.selectedMergeCodes.includes(s.code)}
                    onChange={() => toggleMerge(s.code)}
                  />
                  {s.code} · {s.name}
                </label>
              ))}
              <button
                type="button"
                className="btn btn-primary !min-h-10 text-xs"
                disabled={mode.selectedMergeCodes.length < 2}
                onClick={() => mergeCodes(mode.selectedMergeCodes)}
              >
                <Merge size={14} aria-hidden />
                Merge selected
              </button>
            </div>
          </fieldset>
        )}

        <section className="card mb-4 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Subjects ({mode.subjects.length})</h2>
            <button
              type="button"
              className="btn !min-h-10 text-xs"
              onClick={() =>
                setMode({
                  ...mode,
                  subjects: [
                    ...mode.subjects,
                    { code: `SUB${mode.subjects.length + 1}`, name: "" },
                  ],
                })
              }
            >
              <Plus size={14} aria-hidden />
              Add subject
            </button>
          </div>
          <ul className="m-0 grid list-none gap-2 p-0">
            {mode.subjects.map((subj, idx) => (
              <li
                key={idx}
                className="grid grid-cols-[7rem_1fr_44px] items-center gap-2"
              >
                <input
                  className="field"
                  aria-label={`Subject ${idx + 1} code`}
                  placeholder="Code"
                  value={subj.code}
                  onChange={(e) => updateSubject(idx, { code: e.target.value })}
                />
                <input
                  className="field"
                  aria-label={`Subject ${idx + 1} name`}
                  placeholder="Subject name"
                  value={subj.name}
                  onChange={(e) => updateSubject(idx, { name: e.target.value })}
                />
                <button
                  type="button"
                  className="btn !px-0 text-danger"
                  aria-label={`Delete subject ${idx + 1}`}
                  onClick={() => deleteSubject(idx)}
                >
                  <Trash2 size={16} />
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="mb-4">
          <h2 className="mb-2 text-lg font-semibold">Classes ({mode.slots.length})</h2>
          <ul className="m-0 grid list-none gap-2 p-0">
            {mode.slots.map((slot, idx) => (
              <li
                key={idx}
                className="card grid grid-cols-2 gap-2 p-3 lg:grid-cols-[1fr_7rem_7.5rem_7.5rem_44px]"
              >
                <select
                  className="field col-span-2 lg:col-span-1"
                  aria-label={`Row ${idx + 1} subject`}
                  value={slot.subject_code}
                  onChange={(e) =>
                    setMode({
                      ...mode,
                      slots: mode.slots.map((s, i) =>
                        i === idx ? { ...s, subject_code: e.target.value } : s,
                      ),
                    })
                  }
                >
                  {mode.subjects.map((subj) => (
                    <option key={subj.code} value={subj.code}>
                      {subj.code} · {subj.name || "Untitled"}
                    </option>
                  ))}
                </select>
                <select
                  className="field"
                  aria-label={`Row ${idx + 1} day`}
                  value={slot.day_of_week}
                  onChange={(e) =>
                    setMode({
                      ...mode,
                      slots: mode.slots.map((s, i) =>
                        i === idx ? { ...s, day_of_week: Number(e.target.value) as DayOfWeek } : s,
                      ),
                    })
                  }
                >
                  {DAY_NAMES_SHORT.map((d, n) => (
                    <option key={d} value={n}>
                      {d}
                    </option>
                  ))}
                </select>
                <input
                  className="field"
                  type="time"
                  aria-label={`Row ${idx + 1} start`}
                  value={slot.start_time}
                  onChange={(e) =>
                    setMode({
                      ...mode,
                      slots: mode.slots.map((s, i) =>
                        i === idx ? { ...s, start_time: e.target.value } : s,
                      ),
                    })
                  }
                />
                <input
                  className="field"
                  type="time"
                  aria-label={`Row ${idx + 1} end`}
                  value={slot.end_time}
                  onChange={(e) =>
                    setMode({
                      ...mode,
                      slots: mode.slots.map((s, i) =>
                        i === idx ? { ...s, end_time: e.target.value } : s,
                      ),
                    })
                  }
                />
                <button
                  type="button"
                  className="btn !px-0 text-danger"
                  aria-label={`Delete row ${idx + 1}`}
                  onClick={() =>
                    setMode({
                      ...mode,
                      slots: mode.slots.filter((_, i) => i !== idx),
                    })
                  }
                >
                  <Trash2 size={16} />
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="btn mt-3"
            disabled={!mode.subjects.length}
            onClick={() =>
              setMode({
                ...mode,
                slots: [
                  ...mode.slots,
                  {
                    day_of_week: 1,
                    subject_code: mode.subjects[0].code,
                    start_time: "09:00",
                    end_time: "10:00",
                  },
                ],
              })
            }
          >
            <Plus size={16} aria-hidden />
            Add class
          </button>
        </section>

        <div className="card flex flex-wrap items-end gap-3 p-4">
          <label className="grid gap-1 text-sm font-medium">
            Effective from
            <input
              className="field"
              type="date"
              value={mode.effectiveFrom}
              onChange={(e) => setMode({ ...mode, effectiveFrom: e.target.value })}
            />
          </label>
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving || validationErrors.length > 0}
            onClick={() => void commitImport()}
          >
            {saving ? "Saving…" : "Confirm & Save"}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setMode({ kind: "none" });
              setError(null);
            }}
          >
            Discard
          </button>
          {(error || validationErrors.length > 0) && (
            <div role="alert" className="w-full text-sm text-danger">
              {error && <p>{error}</p>}
              {validationErrors.map((err, i) => (
                <p key={i}>{err}</p>
              ))}
            </div>
          )}
        </div>
      </>
    );
  }

  // Renew existing timetable version mode (preserves slot_id)
  if (mode.kind === "renew") {
    const saveRenew = async () => {
      setError(null);
      setSaving(true);
      try {
        await renew(mode.effectiveFrom, mode.slots);
        toast(
          mode.effectiveFrom > today
            ? `Scheduled from ${mode.effectiveFrom}`
            : "Timetable updated and active",
        );
        setMode({ kind: "none" });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not save timetable version.");
      } finally {
        setSaving(false);
      }
    };

    return (
      <>
        <Head
          title="Edit timetable"
          sub="Creates a new version from the chosen date so historical attendance stays intact."
        />
        <ul className="m-0 grid list-none gap-2 p-0">
          {mode.slots.map((slot, idx) => (
            <li
              key={slot.slot_id}
              className="card grid grid-cols-2 gap-2 p-3 lg:grid-cols-[1fr_7rem_7.5rem_7.5rem_44px]"
            >
              <select
                className="field col-span-2 lg:col-span-1"
                aria-label={`Slot ${idx + 1} subject`}
                value={slot.subject_id}
                onChange={(e) =>
                  setMode({
                    ...mode,
                    slots: mode.slots.map((s, i) =>
                      i === idx ? { ...s, subject_id: e.target.value } : s,
                    ),
                  })
                }
              >
                {enrolledSubjects.map((subj) => (
                  <option key={subj.id} value={subj.id}>
                    {subj.name} ({subj.code})
                  </option>
                ))}
              </select>
              <select
                className="field"
                aria-label={`Slot ${idx + 1} day`}
                value={slot.day_of_week}
                onChange={(e) =>
                  setMode({
                    ...mode,
                    slots: mode.slots.map((s, i) =>
                      i === idx ? { ...s, day_of_week: Number(e.target.value) as DayOfWeek } : s,
                    ),
                  })
                }
              >
                {DAY_NAMES_SHORT.map((d, n) => (
                  <option key={d} value={n}>
                    {d}
                  </option>
                ))}
              </select>
              <input
                className="field"
                type="time"
                aria-label={`Slot ${idx + 1} start`}
                value={slot.start_time}
                onChange={(e) =>
                  setMode({
                    ...mode,
                    slots: mode.slots.map((s, i) =>
                      i === idx ? { ...s, start_time: e.target.value } : s,
                    ),
                  })
                }
              />
              <input
                className="field"
                type="time"
                aria-label={`Slot ${idx + 1} end`}
                value={slot.end_time}
                onChange={(e) =>
                  setMode({
                    ...mode,
                    slots: mode.slots.map((s, i) =>
                      i === idx ? { ...s, end_time: e.target.value } : s,
                    ),
                  })
                }
              />
              <button
                type="button"
                className="btn !px-0 text-danger"
                aria-label={`Delete slot ${idx + 1}`}
                onClick={() =>
                  setMode({
                    ...mode,
                    slots: mode.slots.filter((_, i) => i !== idx),
                  })
                }
              >
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>

        <button
          type="button"
          className="btn mt-3"
          onClick={() =>
            setMode({
              ...mode,
              slots: [
                ...mode.slots,
                {
                  slot_id: newId(),
                  day_of_week: 1,
                  subject_id: enrolledSubjects[0].id,
                  start_time: "09:00",
                  end_time: "10:00",
                },
              ],
            })
          }
        >
          <Plus size={16} aria-hidden />
          Add class
        </button>

        <div className="card mt-4 flex flex-wrap items-end gap-3 p-4">
          <label className="grid gap-1 text-sm font-medium">
            Effective from
            <input
              className="field"
              type="date"
              value={mode.effectiveFrom}
              onChange={(e) => setMode({ ...mode, effectiveFrom: e.target.value })}
            />
          </label>
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving || mode.slots.length === 0}
            onClick={() => void saveRenew()}
          >
            {saving ? "Saving…" : "Confirm & Save"}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setMode({ kind: "none" });
              setError(null);
            }}
          >
            Discard
          </button>
          {error && (
            <p role="alert" className="w-full text-sm text-danger">
              {error}
            </p>
          )}
        </div>
      </>
    );
  }

  return (
    <>
      <Head
        title="Timetable"
        sub={
          activeVersion
            ? `Active version effective from ${activeVersion.effective_from}`
            : "No active timetable"
        }
      >
        {activeVersion && (
          <button type="button" className="btn" onClick={startRenewOrManual}>
            <Pencil size={16} aria-hidden />
            Edit
          </button>
        )}
      </Head>

      {upcomingVersions.map((v) => (
        <div
          key={v.id}
          className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-info-bg p-3 text-sm text-info"
        >
          <span>
            Scheduled timetable effective from <strong>{v.effective_from}</strong> ({v.slots.length}{" "}
            slots)
          </span>
          <button
            type="button"
            className="btn !min-h-9 !px-3 text-xs"
            onClick={() =>
              void deleteVersion(v.id).then(() => toast("Scheduled version cancelled"))
            }
          >
            Cancel schedule
          </button>
        </div>
      ))}

      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={onDrop}
        className={`mb-4 grid cursor-pointer place-items-center gap-2 rounded-(--radius) border-2 border-dashed p-6 text-center focus-within:outline-2 ${
          drag ? "border-accent bg-sunken" : "border-line"
        }`}
      >
        <Upload aria-hidden className="text-accent" />
        <b>{busyFile ? `Reading ${busyFile}…` : "Choose a file, or drop it here"}</b>
        <span className="text-sm text-muted">
          PDF, Excel (.xlsx/.xls), CSV, PNG or JPG · Excel &amp; CSV work offline
        </span>
        {busyFile && <progress className="w-48" aria-label="Parsing" />}
        <input
          type="file"
          className="sr-only"
          accept=".pdf,.xlsx,.xls,.csv,.png,.jpg,.jpeg"
          disabled={!!busyFile}
          onChange={onFileInput}
        />
      </label>

      {error && (
        <p role="alert" className="mb-3 rounded-lg bg-danger-bg p-3 text-sm text-danger">
          {error}
        </p>
      )}

      <button type="button" className="btn mb-5" onClick={startRenewOrManual}>
        <Plus size={16} aria-hidden />
        Add classes by hand
      </button>

      {!activeVersion ? (
        <Empty
          title="No timetable yet"
          text="Upload a file or add classes by hand."
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {([1, 2, 3, 4, 5, 6, 0] as DayOfWeek[]).map((day) => {
            const daySlots = activeVersion.slots
              .filter((s) => s.day_of_week === day)
              .slice()
              .sort((a, b) => a.start_time.localeCompare(b.start_time));
            if (!daySlots.length) return null;
            return (
              <section key={day} className="card p-4">
                <h2 className="mb-2 text-lg font-semibold">{formatDayName(day, false)}</h2>
                {daySlots.map((slot) => {
                  const subj = subjectMap.get(slot.subject_id);
                  return (
                    <p
                      key={slot.slot_id}
                      className="flex justify-between gap-3 border-t border-line py-2 text-sm"
                    >
                      <span className="shrink-0 text-muted">
                        {slot.start_time}–{slot.end_time}
                      </span>
                      <span className="text-right font-medium">
                        {subj ? subj.name : slot.subject_id}
                        {subj && (
                          <span className="ml-1 text-xs font-normal text-muted">
                            ({subj.code})
                          </span>
                        )}
                      </span>
                    </p>
                  );
                })}
              </section>
            );
          })}
        </div>
      )}

      {versions.length > 0 && (
        <section className="card mt-6 p-4">
          <h2 className="mb-2 text-lg font-semibold">Version history ({versions.length})</h2>
          <ul className="m-0 list-none divide-y divide-line p-0 text-sm">
            {versions.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  Effective <strong>{v.effective_from}</strong>
                  {activeVersion?.id === v.id && (
                    <span className="ml-2 rounded-full bg-success-bg px-2 py-0.5 text-xs font-semibold text-success">
                      Active
                    </span>
                  )}
                </span>
                <span className="text-xs text-muted">{v.slots.length} slots</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
