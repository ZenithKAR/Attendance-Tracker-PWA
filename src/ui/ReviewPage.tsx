import { useEffect, useState } from "react";
import { CheckCircle2, CloudOff } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAppUI } from "../hooks/useAppUI";
import { useSync } from "../hooks/useSync";
import { useToday } from "../hooks/useToday";
import type { AttendanceStatus } from "../types/attendance";
import { AttendanceControls, Empty, Head } from "./components";

export function ReviewPage() {
  const navigate = useNavigate();
  const { toast } = useAppUI();
  const { isOnline } = useSync();
  const { today, isTodayHoliday, classes, markStatus } = useToday();

  const [draft, setDraft] = useState<Record<string, AttendanceStatus>>({});
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDraft((prev) => {
      const next = { ...prev };
      for (const item of classes) {
        const key = `${item.slot_id}-${item.subject_id}`;
        if (!next[key] && item.log?.status) {
          next[key] = item.log.status;
        }
      }
      return next;
    });
  }, [classes]);

  const keyOf = (slotId: string, subjectId: string) => `${slotId}-${subjectId}`;
  const reviewedCount = classes.filter((c) => draft[keyOf(c.slot_id, c.subject_id)]).length;

  if (done) {
    return (
      <Empty
        title="Day reviewed"
        text={
          isOnline
            ? `${reviewedCount} classes confirmed.`
            : `${reviewedCount} classes saved on this device. They will sync when you reconnect.`
        }
      >
        <CheckCircle2 className="text-success" size={36} aria-hidden />
        <button
          type="button"
          className="btn btn-primary mt-2"
          onClick={() => navigate("/")}
        >
          See updated dashboard
        </button>
      </Empty>
    );
  }

  if (isTodayHoliday) {
    return (
      <Empty title="Holiday today" text="Today is marked as a holiday. No classes to review.">
        <button type="button" className="btn" onClick={() => navigate("/")}>
          Back to dashboard
        </button>
      </Empty>
    );
  }

  if (!classes.length) {
    return (
      <Empty title="Nothing to review" text="There are no classes scheduled today.">
        <button type="button" className="btn" onClick={() => navigate("/")}>
          Back to dashboard
        </button>
      </Empty>
    );
  }

  const changed = classes.filter((c) => {
    const d = draft[keyOf(c.slot_id, c.subject_id)];
    return d && d !== c.log?.status;
  });

  async function submitAll() {
    setBusy(true);
    try {
      for (const item of changed) {
        const nextStatus = draft[keyOf(item.slot_id, item.subject_id)];
        if (nextStatus) {
          await markStatus(item, nextStatus);
        }
      }
      if (changed.length > 0) {
        toast("Day submitted");
      }
      setDone(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Head
        title="End-of-day review"
        sub={`${reviewedCount} of ${classes.length} classes reviewed · ${today}`}
      >
        <button
          type="button"
          className="btn"
          onClick={() =>
            setDraft((prev) => {
              const next = { ...prev };
              for (const item of classes) {
                const k = keyOf(item.slot_id, item.subject_id);
                if (!next[k]) next[k] = "PRESENT";
              }
              return next;
            })
          }
        >
          Fill unmarked as present
        </button>
      </Head>

      <progress
        className="mb-4 h-2 w-full accent-(--accent)"
        value={reviewedCount}
        max={classes.length}
        aria-label="Review progress"
      />

      <ul className="m-0 grid list-none gap-3 p-0">
        {classes.map((item) => {
          const k = keyOf(item.slot_id, item.subject_id);
          const picked = draft[k];
          return (
            <li
              key={k}
              className={`card grid gap-3 p-4 ${picked ? "" : "!border-warning"}`}
            >
              <div>
                <h2 className="text-lg font-semibold">{item.subject_name}</h2>
                <p className="text-sm text-muted">
                  {item.start_time}–{item.end_time} · {item.subject_code}
                </p>
              </div>
              {!picked && (
                <p className="text-sm font-medium text-warning">Not confirmed yet</p>
              )}
              {!isOnline && item.log && (
                <p className="flex items-center gap-1 text-sm text-info">
                  <CloudOff size={14} aria-hidden />
                  Saved locally, queued to sync
                </p>
              )}
              <AttendanceControls
                label={`Review ${item.subject_name} ${item.start_time}`}
                value={picked}
                onPick={(status) => setDraft((prev) => ({ ...prev, [k]: status }))}
              />
            </li>
          );
        })}
      </ul>

      <button
        type="button"
        className="btn btn-primary mt-4 w-full"
        disabled={busy || reviewedCount < classes.length}
        onClick={() => void submitAll()}
      >
        {reviewedCount < classes.length
          ? `Review ${classes.length - reviewedCount} more to submit`
          : "Submit all"}
      </button>
    </>
  );
}
