import { useToday } from "../hooks/useToday";

export function ReviewPage() {
  const { today, isTodayHoliday, classes, markStatus } = useToday();

  return (
    <section aria-labelledby="review-heading" className="space-y-4">
      <div>
        <h2 id="review-heading" className="text-lg font-semibold">
          End-of-Day Confirmation
        </h2>
        <p className="text-sm text-slate-600">Date: {today}</p>
      </div>

      {isTodayHoliday ? (
        <p className="rounded border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">
          Today is marked as a holiday. No classes scheduled.
        </p>
      ) : classes.length === 0 ? (
        <p className="rounded border border-slate-200 bg-white p-4 text-sm text-slate-600">
          No classes scheduled for today.
        </p>
      ) : (
        <ul className="space-y-2">
          {classes.map((item) => {
            const current = item.log?.status ?? null;
            return (
              <li
                key={`${item.slot_id}-${item.subject_id}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded border border-slate-200 bg-white p-4"
              >
                <div>
                  <p className="text-sm font-medium">
                    {item.subject_name}{" "}
                    <span className="text-xs font-normal text-slate-500">
                      ({item.subject_code})
                    </span>
                  </p>
                  <p className="text-xs text-slate-600">
                    {item.start_time}–{item.end_time}
                    {current ? ` · Marked ${current}` : " · Unmarked"}
                  </p>
                </div>

                <div className="flex gap-1.5">
                  <button
                    type="button"
                    aria-pressed={current === "PRESENT"}
                    onClick={() => void markStatus(item, "PRESENT")}
                    className={`rounded px-3 py-1.5 text-xs font-medium ${
                      current === "PRESENT"
                        ? "bg-emerald-700 text-white"
                        : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                    }`}
                  >
                    Present
                  </button>
                  <button
                    type="button"
                    aria-pressed={current === "ABSENT"}
                    onClick={() => void markStatus(item, "ABSENT")}
                    className={`rounded px-3 py-1.5 text-xs font-medium ${
                      current === "ABSENT"
                        ? "bg-red-700 text-white"
                        : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                    }`}
                  >
                    Absent
                  </button>
                  <button
                    type="button"
                    aria-pressed={current === "CANCELLED"}
                    onClick={() => void markStatus(item, "CANCELLED")}
                    className={`rounded px-3 py-1.5 text-xs font-medium ${
                      current === "CANCELLED"
                        ? "bg-slate-700 text-white"
                        : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
                    }`}
                  >
                    Cancelled
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
