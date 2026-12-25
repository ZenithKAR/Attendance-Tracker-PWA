import { useState } from "react";
import { ClipboardCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAppUI } from "../hooks/useAppUI";
import { usePending } from "../hooks/usePending";
import { useToday } from "../hooks/useToday";
import type { AttendanceStatus, ScheduledClassItem } from "../types/attendance";
import { AttendanceControls, Empty, Head, Sheet } from "./components";

const STATUS_LABEL: Record<AttendanceStatus, string> = {
  PRESENT: "present",
  ABSENT: "absent",
  CANCELLED: "cancelled",
};

export function AttendancePage() {
  const navigate = useNavigate();
  const { toast } = useAppUI();
  const { today, isTodayHoliday, classes, markStatus, clearStatus } = useToday();
  const { pending, markStatus: markPendingStatus } = usePending();
  const [change, setChange] = useState<{
    item: ScheduledClassItem;
    next: AttendanceStatus | null;
  } | null>(null);

  const earlierPending = pending.filter((p) => p.date < today);

  async function applyChange(item: ScheduledClassItem, next: AttendanceStatus | null) {
    const prev = item.log?.status ?? null;
    if (next === null) {
      await clearStatus(item);
      toast("Record cleared", () => {
        if (prev) {
          void markStatus(item, prev);
          toast("Change undone");
        }
      });
    } else {
      const saved = await markStatus(item, next);
      const message = prev
        ? "Record corrected"
        : `${item.subject_name}: marked ${STATUS_LABEL[next]}`;
      toast(message, () => {
        if (prev) {
          void markStatus(item, prev);
        } else if (saved) {
          void clearStatus({ ...item, log: saved });
        }
        toast("Change undone");
      });
    }
  }

  function handlePick(item: ScheduledClassItem, status: AttendanceStatus) {
    const existing = item.log?.status ?? null;
    if (existing === status) return;
    if (existing) {
      setChange({ item, next: status });
      return;
    }
    void applyChange(item, status);
  }

  return (
    <>
      <Head
        title="Today"
        sub={
          isTodayHoliday
            ? `${today} · Holiday`
            : `${classes.length} ${classes.length === 1 ? "class" : "classes"} scheduled · ${today}`
        }
      >
        {!isTodayHoliday && classes.length > 0 && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => navigate("/review")}
          >
            <ClipboardCheck size={18} aria-hidden />
            End-of-day review
          </button>
        )}
      </Head>

      {isTodayHoliday ? (
        <Empty
          title="Holiday today"
          text="Today is marked as a holiday in semester settings. No classes are scheduled."
        >
          <button type="button" className="btn" onClick={() => navigate("/settings")}>
            Manage holidays
          </button>
        </Empty>
      ) : classes.length === 0 ? (
        <Empty title="No classes today" text="Enjoy the day off, or check your timetable.">
          <button type="button" className="btn" onClick={() => navigate("/timetable")}>
            View timetable
          </button>
        </Empty>
      ) : (
        <ul className="m-0 grid list-none gap-3 p-0">
          {classes.map((item) => {
            const current = item.log?.status ?? null;
            return (
              <li
                key={`${item.slot_id}-${item.subject_id}`}
                className="card grid gap-3 p-4 lg:grid-cols-[1fr_22rem] lg:items-center"
              >
                <div>
                  <h2 className="text-lg font-semibold">{item.subject_name}</h2>
                  <p className="text-sm text-muted">
                    {item.start_time}–{item.end_time} · {item.subject_code}
                  </p>
                  {current && (
                    <button
                      type="button"
                      className="min-h-11 cursor-pointer text-sm text-accent underline"
                      onClick={() => setChange({ item, next: null })}
                    >
                      Clear mark
                    </button>
                  )}
                </div>
                <AttendanceControls
                  label={`Mark ${item.subject_name} ${item.start_time}`}
                  value={current}
                  onPick={(status) => handlePick(item, status)}
                />
              </li>
            );
          })}
        </ul>
      )}

      {earlierPending.length > 0 && (
        <section aria-labelledby="earlier-pending-heading" className="mt-8">
          <h2 id="earlier-pending-heading" className="mb-3 text-xl font-semibold">
            Earlier pending confirmations ({earlierPending.length})
          </h2>
          <ul className="m-0 grid list-none gap-3 p-0">
            {earlierPending.map((item) => (
              <li
                key={`${item.date}-${item.slot_id}-${item.subject_id}`}
                className="card grid gap-3 border-warning/40 p-4 lg:grid-cols-[1fr_22rem] lg:items-center"
              >
                <div>
                  <h3 className="text-lg font-semibold">{item.subject_name}</h3>
                  <p className="text-sm text-muted">
                    {item.date} · {item.start_time}–{item.end_time} · {item.subject_code}
                  </p>
                </div>
                <AttendanceControls
                  label={`Mark ${item.subject_name} on ${item.date}`}
                  onPick={(status) =>
                    void markPendingStatus(item, status).then(() => {
                      toast(`${item.subject_name} (${item.date}): marked ${STATUS_LABEL[status]}`);
                    })
                  }
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      {change && (
        <Sheet
          title={change.next ? "Change this record?" : "Clear this record?"}
          onClose={() => setChange(null)}
        >
          <p>
            {change.item.subject_name} at {change.item.start_time} is marked{" "}
            {STATUS_LABEL[change.item.log!.status]}.{" "}
            {change.next
              ? `It will become ${STATUS_LABEL[change.next]}.`
              : "It will go back to unmarked."}
          </p>
          <button
            type="button"
            className="btn btn-primary mt-4 w-full"
            onClick={() => {
              const target = change;
              setChange(null);
              void applyChange(target.item, target.next);
            }}
          >
            Confirm
          </button>
        </Sheet>
      )}
    </>
  );
}
