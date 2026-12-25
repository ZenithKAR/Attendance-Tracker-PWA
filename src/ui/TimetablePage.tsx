import { useState } from "react";
import { Link } from "react-router-dom";
import { newId } from "../db/repositories";
import { formatDayName, getTodayISO } from "../lib/dates";
import { useSubjects } from "../hooks/useSubjects";
import { useTimetable } from "../hooks/useTimetable";
import type { DayOfWeek, TimetableSlot } from "../types/attendance";

export function TimetablePage() {
  const { versions, activeVersion, renew } = useTimetable();
  const { subjects } = useSubjects();

  const [editing, setEditing] = useState(false);
  const [effectiveFrom, setEffectiveFrom] = useState(getTodayISO());
  const [draftSlots, setDraftSlots] = useState<TimetableSlot[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const subjectMap = new Map(subjects.map((s) => [s.id, s]));

  function startRenew() {
    setError(null);
    setMessage(null);
    setEffectiveFrom(getTodayISO());
    setDraftSlots(activeVersion ? activeVersion.slots.map((s) => ({ ...s })) : []);
    setEditing(true);
  }

  function addDraftSlot() {
    if (subjects.length === 0) {
      setError("Add a subject first before adding timetable slots.");
      return;
    }
    setDraftSlots((prev) => [
      ...prev,
      {
        slot_id: newId(),
        day_of_week: 1,
        subject_id: subjects[0].id,
        start_time: "09:00",
        end_time: "10:00",
      },
    ]);
  }

  async function saveRenewed() {
    setError(null);
    setMessage(null);
    try {
      await renew(effectiveFrom, draftSlots);
      setEditing(false);
      setMessage(`Saved new timetable version effective ${effectiveFrom}. Historical logs were untouched.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save timetable version.");
    }
  }

  const displayedSlots = activeVersion
    ? activeVersion.slots
        .slice()
        .sort((a, b) =>
          a.day_of_week !== b.day_of_week
            ? a.day_of_week - b.day_of_week
            : a.start_time.localeCompare(b.start_time),
        )
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Timetable</h2>
          <p className="text-sm text-slate-600">
            {activeVersion
              ? `Active version effective from ${activeVersion.effective_from}`
              : "No active timetable version yet."}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={startRenew}
            className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-100"
          >
            {activeVersion ? "Edit / Renew" : "Create manually"}
          </button>
          <Link
            to="/timetable/import"
            className="rounded bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
          >
            Upload / Import
          </Link>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="rounded bg-emerald-50 p-3 text-sm text-emerald-700">
          {message}
        </p>
      )}

      {editing ? (
        <section className="space-y-4 rounded border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-semibold">New timetable version (never modifies old versions)</h3>
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="renew-date" className="text-sm font-medium">
              Effective from
            </label>
            <input
              id="renew-date"
              type="date"
              value={effectiveFrom}
              onChange={(e) => setEffectiveFrom(e.target.value)}
              className="rounded border border-slate-300 px-2.5 py-1 text-sm"
            />
            <button
              type="button"
              onClick={addDraftSlot}
              className="rounded border border-slate-300 px-2.5 py-1 text-xs hover:bg-slate-100"
            >
              + Add slot
            </button>
          </div>

          <div className="overflow-x-auto">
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
                {draftSlots.map((slot, idx) => (
                  <tr key={slot.slot_id} className="border-b border-slate-100">
                    <td className="py-1.5 pr-2">
                      <select
                        value={slot.day_of_week}
                        onChange={(e) => {
                          const day = Number(e.target.value) as DayOfWeek;
                          setDraftSlots((prev) =>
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
                        value={slot.start_time}
                        onChange={(e) =>
                          setDraftSlots((prev) =>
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
                        value={slot.end_time}
                        onChange={(e) =>
                          setDraftSlots((prev) =>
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
                        value={slot.subject_id}
                        onChange={(e) =>
                          setDraftSlots((prev) =>
                            prev.map((s, i) =>
                              i === idx ? { ...s, subject_id: e.target.value } : s,
                            ),
                          )
                        }
                        className="rounded border border-slate-300 px-2 py-1 text-xs"
                      >
                        {subjects.map((subj) => (
                          <option key={subj.id} value={subj.id}>
                            {subj.name} ({subj.code})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-1.5 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setDraftSlots((prev) => prev.filter((_, i) => i !== idx))
                        }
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

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void saveRenewed()}
              className="rounded bg-slate-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
            >
              Save new version
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="rounded border border-slate-300 px-4 py-1.5 text-sm hover:bg-slate-100"
            >
              Cancel
            </button>
          </div>
        </section>
      ) : (
        <section className="rounded border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-semibold">Current weekly schedule</h3>
          {displayedSlots.length === 0 ? (
            <p className="mt-2 text-sm text-slate-600">No slots in active version.</p>
          ) : (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-600">
                    <th className="py-2 pr-3">Day</th>
                    <th className="py-2 pr-3">Time</th>
                    <th className="py-2">Subject</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedSlots.map((slot) => {
                    const subj = subjectMap.get(slot.subject_id);
                    return (
                      <tr key={slot.slot_id} className="border-b border-slate-100">
                        <td className="py-2 pr-3">{formatDayName(slot.day_of_week, false)}</td>
                        <td className="py-2 pr-3 font-mono text-xs">
                          {slot.start_time}–{slot.end_time}
                        </td>
                        <td className="py-2">
                          {subj ? `${subj.name} (${subj.code})` : slot.subject_id}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <section className="rounded border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold">Version history ({versions.length})</h3>
        {versions.length === 0 ? (
          <p className="mt-2 text-sm text-slate-600">No saved versions yet.</p>
        ) : (
          <ul className="mt-2 space-y-1 text-sm">
            {versions.map((v) => (
              <li
                key={v.id}
                className="flex items-center justify-between border-b border-slate-100 py-1.5"
              >
                <span>
                  Effective <strong>{v.effective_from}</strong>
                  {activeVersion?.id === v.id && (
                    <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-xs text-emerald-800">
                      Active
                    </span>
                  )}
                </span>
                <span className="text-xs text-slate-500">{v.slots.length} slots</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
