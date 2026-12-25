import { useMemo, useState } from "react";
import { Ban, Check, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useStats } from "../hooks/useStats";
import { useSubjects } from "../hooks/useSubjects";
import { DAY_NAMES_SHORT, toLocalISODate } from "../lib/dates";
import type { AttendanceStatus } from "../types/attendance";
import { Empty, Head } from "./components";

const MARK: Record<AttendanceStatus, readonly [string, typeof Check, string]> = {
  PRESENT: ["Present", Check, "bg-success-bg text-success"],
  ABSENT: ["Absent", X, "bg-danger-bg text-danger"],
  CANCELLED: ["Cancelled", Ban, "bg-neutral-bg text-neutral"],
};

export function HistoryPage() {
  const { subjects } = useSubjects();
  const { logs } = useStats();

  const [f, setF] = useState({ subjectId: "", status: "", from: "", to: "" });
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [limit, setLimit] = useState(14);

  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  const rows = useMemo(
    () =>
      logs.filter(
        (r) =>
          r.deleted_at === null &&
          (!f.subjectId || r.subject_id === f.subjectId) &&
          (!f.status || r.status === f.status) &&
          (!f.from || r.date >= f.from) &&
          (!f.to || r.date <= f.to),
      ),
    [logs, f],
  );

  const dates = useMemo(
    () => [...new Set(rows.map((r) => r.date))].sort().reverse(),
    [rows],
  );

  const formatDay = (d: string) =>
    new Date(`${d}T00:00`).toLocaleDateString("en-IN", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    });

  const setFilter = (k: keyof typeof f, v: string) => {
    setF({ ...f, [k]: v });
    setLimit(14);
  };

  const shiftMonth = (n: number) =>
    setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));

  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const picked = f.from && f.from === f.to ? f.from : "";

  return (
    <>
      <Head title="History" sub={`${rows.length} ${rows.length === 1 ? "record" : "records"}`} />

      <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
        <label className="text-xs text-muted">
          Subject
          <select
            className="field"
            value={f.subjectId}
            onChange={(e) => setFilter("subjectId", e.target.value)}
          >
            <option value="">All subjects</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.code})
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-muted">
          Status
          <select
            className="field"
            value={f.status}
            onChange={(e) => setFilter("status", e.target.value)}
          >
            <option value="">All statuses</option>
            {(Object.keys(MARK) as AttendanceStatus[]).map((k) => (
              <option key={k} value={k}>
                {MARK[k][0]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-muted">
          From
          <input
            className="field"
            type="date"
            value={f.from}
            onChange={(e) => setFilter("from", e.target.value)}
          />
        </label>
        <label className="text-xs text-muted">
          To
          <input
            className="field"
            type="date"
            value={f.to}
            onChange={(e) => setFilter("to", e.target.value)}
          />
        </label>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[20rem_1fr]">
        <section className="card p-3" aria-label="Calendar">
          <div className="flex items-center justify-between">
            <button
              type="button"
              className="btn !px-3"
              onClick={() => shiftMonth(-1)}
              aria-label="Previous month"
            >
              <ChevronLeft size={16} />
            </button>
            <h2 className="font-semibold">
              {month.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}
            </h2>
            <button
              type="button"
              className="btn !px-3"
              onClick={() => shiftMonth(1)}
              aria-label="Next month"
            >
              <ChevronRight size={16} />
            </button>
          </div>
          <div className="mt-2 grid grid-cols-7 gap-0.5 text-center text-sm">
            {DAY_NAMES_SHORT.map((d) => (
              <span key={d} className="text-xs text-muted">
                {d[0]}
              </span>
            ))}
            {Array.from({ length: month.getDay() }, (_, i) => (
              <span key={i} />
            ))}
            {Array.from({ length: daysInMonth }, (_, i) => {
              const d = toLocalISODate(new Date(month.getFullYear(), month.getMonth(), i + 1));
              const has = logs.filter((r) => r.deleted_at === null && r.date === d);
              const absent = has.some((r) => r.status === "ABSENT");
              return (
                <button
                  key={d}
                  type="button"
                  disabled={!has.length}
                  aria-pressed={picked === d}
                  aria-label={`${formatDay(d)}${
                    has.length
                      ? `, ${has.length} records${absent ? ", includes absence" : ""}`
                      : ""
                  }`}
                  onClick={() =>
                    setF({
                      ...f,
                      from: picked === d ? "" : d,
                      to: picked === d ? "" : d,
                    })
                  }
                  className={`min-h-11 cursor-pointer rounded-md disabled:cursor-default disabled:text-muted disabled:opacity-50 ${
                    picked === d ? "bg-accent text-on-accent" : ""
                  }`}
                >
                  {i + 1}
                  <span className="block h-3 text-[10px] leading-3">
                    {has.length ? (absent ? "✕" : "•") : ""}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-muted">• classes recorded · ✕ includes an absence</p>
        </section>

        <div className="grid gap-3">
          {!rows.length && (
            <Empty
              title="No records match"
              text="Try a wider date range or clear the filters."
            >
              <button
                type="button"
                className="btn"
                onClick={() => setF({ subjectId: "", status: "", from: "", to: "" })}
              >
                Clear filters
              </button>
            </Empty>
          )}

          {dates.slice(0, limit).map((d) => (
            <section key={d} className="card p-4">
              <h2 className="mb-1 font-semibold">{formatDay(d)}</h2>
              {rows
                .filter((r) => r.date === d)
                .sort((a, b) => a.start_time.localeCompare(b.start_time))
                .map((r) => {
                  const [label, Icon, colorClass] = MARK[r.status];
                  const subj = subjectMap.get(r.subject_id);
                  return (
                    <p
                      key={r.id}
                      className="flex items-center justify-between gap-2 border-t border-line py-2 text-sm"
                    >
                      <span>
                        <span className="font-medium">{subj?.name ?? r.subject_id}</span>
                        <span className="ml-2 text-xs text-muted">{r.start_time}</span>
                      </span>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${colorClass}`}
                      >
                        <Icon size={12} aria-hidden />
                        {label}
                      </span>
                    </p>
                  );
                })}
            </section>
          ))}

          {dates.length > limit && (
            <button type="button" className="btn" onClick={() => setLimit(limit + 14)}>
              Show older
            </button>
          )}
        </div>
      </div>
    </>
  );
}
