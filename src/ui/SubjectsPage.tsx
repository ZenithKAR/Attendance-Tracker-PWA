import { useState, type FormEvent } from "react";
import { useSubjects } from "../hooks/useSubjects";

export function SubjectsPage() {
  const { subjects, addSubject, updateSubject, deleteSubject } = useSubjects();

  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [baselineAttended, setBaselineAttended] = useState(0);
  const [baselineTotal, setBaselineTotal] = useState(0);
  const [baselineDate, setBaselineDate] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await addSubject({
        name,
        code,
        baseline_attended: baselineAttended,
        baseline_total: baselineTotal,
        baseline_date: baselineDate || null,
      });
      setName("");
      setCode("");
      setBaselineAttended(0);
      setBaselineTotal(0);
      setBaselineDate("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add subject.");
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded border border-slate-200 bg-white p-4">
        <h2 className="text-lg font-semibold">Subjects</h2>
        <p className="mt-1 text-xs text-slate-600">
          Lab and theory of the same course are tracked as one subject. Use baseline values if
          you started tracking mid-semester.
        </p>

        {error && (
          <p role="alert" className="mt-2 rounded bg-red-50 p-2 text-sm text-red-700">
            {error}
          </p>
        )}

        <form onSubmit={handleAdd} className="mt-4 grid gap-3 sm:grid-cols-5">
          <input
            type="text"
            placeholder="Name (e.g. Physics)"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded border border-slate-300 px-2.5 py-1.5 text-sm sm:col-span-2"
          />
          <input
            type="text"
            placeholder="Code (e.g. PHY101)"
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className="rounded border border-slate-300 px-2.5 py-1.5 text-sm"
          />
          <input
            type="number"
            min={0}
            title="Baseline attended"
            placeholder="Attended"
            value={baselineAttended}
            onChange={(e) => setBaselineAttended(Number(e.target.value))}
            className="rounded border border-slate-300 px-2.5 py-1.5 text-sm"
          />
          <input
            type="number"
            min={0}
            title="Baseline total"
            placeholder="Total"
            value={baselineTotal}
            onChange={(e) => setBaselineTotal(Number(e.target.value))}
            className="rounded border border-slate-300 px-2.5 py-1.5 text-sm"
          />
          <div className="flex items-center gap-2 sm:col-span-5">
            <label htmlFor="baseline-date" className="text-xs text-slate-600">
              Baseline date (optional):
            </label>
            <input
              id="baseline-date"
              type="date"
              value={baselineDate}
              onChange={(e) => setBaselineDate(e.target.value)}
              className="rounded border border-slate-300 px-2.5 py-1 text-xs"
            />
            <button
              type="submit"
              className="ml-auto rounded bg-slate-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
            >
              Add subject
            </button>
          </div>
        </form>
      </section>

      <section className="rounded border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold">Enrolled subjects ({subjects.length})</h3>
        {subjects.length === 0 ? (
          <p className="mt-2 text-sm text-slate-600">No subjects added yet.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100">
            {subjects.map((subj) => (
              <li
                key={subj.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
              >
                <div>
                  <p className="font-medium">
                    {subj.name}{" "}
                    <span className="text-xs font-normal text-slate-500">({subj.code})</span>
                  </p>
                  <p className="text-xs text-slate-600">
                    Baseline: {subj.baseline_attended}/{subj.baseline_total}
                    {subj.baseline_date ? ` as of ${subj.baseline_date}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void updateSubject(subj.id, {
                        baseline_attended: subj.baseline_attended + 1,
                        baseline_total: subj.baseline_total + 1,
                      })
                    }
                    className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-100"
                  >
                    +1/1 baseline
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteSubject(subj.id)}
                    className="text-xs text-red-700 underline"
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
