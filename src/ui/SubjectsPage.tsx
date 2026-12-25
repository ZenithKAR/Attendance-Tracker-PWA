import { useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { useAppUI } from "../hooks/useAppUI";
import { useSubjects } from "../hooks/useSubjects";
import { Empty, Head } from "./components";

export function SubjectsPage() {
  const { subjects, addSubject, updateSubject, deleteSubject } = useSubjects();
  const { toast } = useAppUI();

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
      toast(`Added ${name.trim()}`);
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
    <>
      <Head
        title="Subjects"
        sub="Lab and theory of the same course are tracked as one subject. Use baseline values if you started mid-semester."
      />

      <section className="card mb-4 p-5">
        <h2 className="mb-3 text-lg font-semibold">Add subject</h2>
        {error && (
          <p role="alert" className="mb-3 rounded-lg bg-danger-bg p-3 text-sm text-danger">
            {error}
          </p>
        )}

        <form onSubmit={handleAdd} className="grid gap-3 sm:grid-cols-4">
          <label className="grid gap-1 text-xs font-medium text-muted sm:col-span-2">
            Name
            <input
              type="text"
              placeholder="e.g. Engineering Physics"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="field text-sm"
            />
          </label>
          <label className="grid gap-1 text-xs font-medium text-muted">
            Code
            <input
              type="text"
              placeholder="e.g. PHY101"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="field text-sm"
            />
          </label>
          <label className="grid gap-1 text-xs font-medium text-muted">
            Baseline date (optional)
            <input
              id="baseline-date"
              type="date"
              value={baselineDate}
              onChange={(e) => setBaselineDate(e.target.value)}
              className="field text-sm"
            />
          </label>
          <label className="grid gap-1 text-xs font-medium text-muted">
            Baseline attended
            <input
              type="number"
              min={0}
              value={baselineAttended}
              onChange={(e) => setBaselineAttended(Number(e.target.value))}
              className="field text-sm"
            />
          </label>
          <label className="grid gap-1 text-xs font-medium text-muted">
            Baseline conducted
            <input
              type="number"
              min={0}
              value={baselineTotal}
              onChange={(e) => setBaselineTotal(Number(e.target.value))}
              className="field text-sm"
            />
          </label>
          <div className="flex items-end sm:col-span-2">
            <button type="submit" className="btn btn-primary w-full sm:w-auto">
              <Plus size={16} aria-hidden />
              Add subject
            </button>
          </div>
        </form>
      </section>

      {subjects.length === 0 ? (
        <Empty
          title="No subjects yet"
          text="Add subjects above or import your timetable to create them automatically."
        >
          <Link to="/timetable" className="btn no-underline">
            Go to timetable
          </Link>
        </Empty>
      ) : (
        <section className="card p-5">
          <h2 className="mb-3 text-lg font-semibold">Enrolled subjects ({subjects.length})</h2>
          <ul className="m-0 list-none divide-y divide-line p-0">
            {subjects.map((subj) => (
              <li
                key={subj.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
              >
                <div>
                  <Link
                    to={`/subjects/${encodeURIComponent(subj.id)}`}
                    className="font-semibold text-ink no-underline hover:text-accent"
                  >
                    {subj.name}
                  </Link>{" "}
                  <span className="text-xs text-muted">({subj.code})</span>
                  <p className="text-xs text-muted">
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
                      }).then(() => toast("Baseline updated"))
                    }
                    className="btn !min-h-9 !px-3 text-xs"
                  >
                    +1/1 baseline
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void deleteSubject(subj.id).then(() => toast(`Removed ${subj.name}`))
                    }
                    className="btn !min-h-9 !px-3 text-xs text-danger"
                    aria-label={`Delete ${subj.name}`}
                  >
                    <Trash2 size={14} aria-hidden />
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
