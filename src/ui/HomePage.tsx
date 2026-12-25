import { Link } from "react-router-dom";
import { usePending } from "../hooks/usePending";
import { useSemester } from "../hooks/useSemester";
import { useStats } from "../hooks/useStats";

export function HomePage() {
  const { activeSemester } = useSemester();
  const { items } = useStats();
  const { pending, markStatus } = usePending();

  return (
    <div className="space-y-6">
      <section aria-labelledby="pending-heading">
        <div className="flex items-center justify-between">
          <h2 id="pending-heading" className="text-base font-semibold">
            Pending Confirmations ({pending.length})
          </h2>
          <Link to="/review" className="text-sm text-sky-700 underline">
            Open daily review
          </Link>
        </div>

        {pending.length === 0 ? (
          <p className="mt-2 rounded border border-slate-200 bg-white p-4 text-sm text-slate-600">
            No pending classes to confirm.
          </p>
        ) : (
          <ul className="mt-2 space-y-2">
            {pending.map((item) => (
              <li
                key={`${item.date}-${item.slot_id}-${item.subject_id}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded border border-amber-200 bg-amber-50 p-3"
              >
                <div>
                  <p className="text-sm font-medium">
                    {item.subject_name}{" "}
                    <span className="text-xs font-normal text-slate-600">
                      ({item.subject_code})
                    </span>
                  </p>
                  <p className="text-xs text-slate-600">
                    {item.date} · {item.start_time}–{item.end_time}
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => void markStatus(item, "PRESENT")}
                    className="rounded bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-600"
                  >
                    Present
                  </button>
                  <button
                    type="button"
                    onClick={() => void markStatus(item, "ABSENT")}
                    className="rounded bg-red-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-600"
                  >
                    Absent
                  </button>
                  <button
                    type="button"
                    onClick={() => void markStatus(item, "CANCELLED")}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Cancelled
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="subjects-heading">
        <div className="flex items-center justify-between">
          <h2 id="subjects-heading" className="text-base font-semibold">
            Subjects{" "}
            {activeSemester && (
              <span className="text-xs font-normal text-slate-500">
                (Target {activeSemester.target_pct}%)
              </span>
            )}
          </h2>
          <Link to="/timetable/import" className="text-sm text-sky-700 underline">
            Import timetable
          </Link>
        </div>

        {items.length === 0 ? (
          <div className="mt-2 rounded border border-slate-200 bg-white p-4 text-sm text-slate-600">
            No subjects yet.{" "}
            <Link to="/timetable/import" className="text-sky-700 underline">
              Upload a timetable
            </Link>{" "}
            or{" "}
            <Link to="/subjects" className="text-sky-700 underline">
              add subjects manually
            </Link>
            .
          </div>
        ) : (
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {items.map(({ subject, stats }) => (
              <article
                key={subject.id}
                className="rounded border border-slate-200 bg-white p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">{subject.name}</h3>
                    <p className="text-xs text-slate-500">{subject.code}</p>
                  </div>
                  <span
                    className={`text-lg font-bold ${
                      stats.noData
                        ? "text-slate-400"
                        : stats.isSafe
                          ? "text-emerald-700"
                          : "text-red-700"
                    }`}
                  >
                    {stats.noData ? "—" : `${stats.currentPct.toFixed(1)}%`}
                  </span>
                </div>

                <dl className="mt-3 space-y-1 text-xs text-slate-700">
                  <div className="flex justify-between">
                    <dt>Attended / Conducted</dt>
                    <dd>
                      {stats.attended} / {stats.conducted}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>{stats.isSafe ? "Safe bunks" : "Recover now"}</dt>
                    <dd>
                      {stats.isSafe
                        ? Number.isFinite(stats.safeBunks)
                          ? stats.safeBunks
                          : "∞"
                        : stats.notRecoverable
                          ? "Not recoverable"
                          : `Attend next ${stats.recoveryClasses}`}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Needed / Remaining</dt>
                    <dd>
                      {stats.needed} / {stats.remaining}
                    </dd>
                  </div>
                </dl>

                {stats.shortEvenIfAllAttended && (
                  <p className="mt-3 rounded bg-red-50 px-2 py-1 text-xs font-medium text-red-700">
                    Short of target — max achievable: {stats.maxAchievablePct.toFixed(1)}%
                  </p>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
